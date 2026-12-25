#![no_std]
//! # Payment Router Factory
//!
//! Deploys routers from a single Wasm hash fixed at construction, so every
//! router created here runs the same code. Anyone integrating can
//! check `is_router(address)` before trusting an address as a router.
//!
//! Addresses are deterministic per `(creator, salt)`: an integrator can compute
//! `router_address` first and use it (for example as an escrow receiver) in the
//! same flow that deploys it.
//!
//! The protocol fee is also fixed at construction. There is no admin: changing
//! the price means deploying a new factory, and existing routers keep theirs.

use payment_router_interface::{ProtocolFee, Recipient, MAX_FEE_BPS};
use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, xdr::ToXdr, Address, Bytes, BytesN,
    ContractExecutable, Env,
    Vec,
};

const DAY_IN_LEDGERS: u32 = 17_280;
const BUMP: u32 = 180 * DAY_IN_LEDGERS;
const THRESHOLD: u32 = BUMP - 30 * DAY_IN_LEDGERS;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum FactoryError {
    /// The fee is above `MAX_FEE_BPS`.
    FeeTooHigh = 1,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    RouterWasm,
    Fee,
    Router(Address),
}

#[contractevent(topics = ["router_created"], data_format = "vec")]
pub struct RouterCreated {
    #[topic]
    pub router: Address,
    #[topic]
    pub creator: Address,
    pub controller: Option<Address>,
    pub recipients: Vec<Recipient>,
}

#[contract]
pub struct PaymentRouterFactory;

#[contractimpl]
impl PaymentRouterFactory {
    pub fn __constructor(
        e: Env,
        router_wasm_hash: BytesN<32>,
        fee: ProtocolFee,
    ) -> Result<(), FactoryError> {
        if fee.bps > MAX_FEE_BPS {
            return Err(FactoryError::FeeTooHigh);
        }
        e.storage().instance().set(&DataKey::Fee, &fee);
        e.storage()
            .instance()
            .set(&DataKey::RouterWasm, &router_wasm_hash);
        e.storage().instance().extend_ttl(THRESHOLD, BUMP);
        Ok(())
    }

    /// Deploys a router. `controller = None` makes it immutable from birth.
    /// The router validates the recipients in its own constructor, so an
    /// invalid split fails the whole call.
    pub fn create(
        e: Env,
        creator: Address,
        salt: BytesN<32>,
        controller: Option<Address>,
        recipients: Vec<Recipient>,
    ) -> Address {
        creator.require_auth();
        let wasm: BytesN<32> = e.storage().instance().get(&DataKey::RouterWasm).unwrap();
        let router = e
            .deployer()
            .with_current_contract(Self::scoped_salt(&e, &creator, &salt))
            .deploy_contract(ContractExecutable::Wasm(wasm), (controller.clone(), recipients.clone(), Self::protocol_fee(e.clone())));

        let key = DataKey::Router(router.clone());
        e.storage().persistent().set(&key, &true);
        e.storage().persistent().extend_ttl(&key, THRESHOLD, BUMP);
        e.storage().instance().extend_ttl(THRESHOLD, BUMP);

        RouterCreated {
            router: router.clone(),
            creator,
            controller,
            recipients,
        }
        .publish(&e);
        router
    }

    /// Address `create(creator, salt, ..)` deploys to.
    pub fn router_address(e: Env, creator: Address, salt: BytesN<32>) -> Address {
        e.deployer()
            .with_current_contract(Self::scoped_salt(&e, &creator, &salt))
            .deployed_address()
    }

    /// True if `router` was deployed by this factory.
    pub fn is_router(e: Env, router: Address) -> bool {
        e.storage().persistent().has(&DataKey::Router(router))
    }

    /// Fee every router created here is born with.
    pub fn protocol_fee(e: Env) -> ProtocolFee {
        e.storage().instance().get(&DataKey::Fee).unwrap()
    }

    pub fn router_wasm_hash(e: Env) -> BytesN<32> {
        e.storage().instance().get(&DataKey::RouterWasm).unwrap()
    }
}

impl PaymentRouterFactory {
    /// Salts are namespaced by creator so nobody can squat someone else's
    /// precomputed address.
    fn scoped_salt(e: &Env, creator: &Address, salt: &BytesN<32>) -> BytesN<32> {
        let mut data: Bytes = creator.clone().to_xdr(e);
        data.append(&salt.clone().into());
        e.crypto().sha256(&data).into()
    }
}

#[cfg(test)]
mod test;
