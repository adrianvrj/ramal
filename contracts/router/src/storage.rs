use payment_router_interface::{ProtocolFee, Recipient, BPS_DENOMINATOR, MAX_FEE_BPS};
use soroban_sdk::{contracttype, Address, Env, Vec};

use crate::error::RouterError;

/// Upper bound on recipients, so a distribution always fits in one
/// transaction's resource limits (see `test::budget_with_max_recipients`).
pub const MAX_RECIPIENTS: u32 = 16;

const DAY_IN_LEDGERS: u32 = 17_280;
const INSTANCE_BUMP: u32 = 30 * DAY_IN_LEDGERS;
const INSTANCE_THRESHOLD: u32 = INSTANCE_BUMP - DAY_IN_LEDGERS;
const PENDING_BUMP: u32 = 90 * DAY_IN_LEDGERS;
const PENDING_THRESHOLD: u32 = PENDING_BUMP - DAY_IN_LEDGERS;

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct RouterConfig {
    pub recipients: Vec<Recipient>,
    /// Who can change the split. `None` = locked forever.
    pub controller: Option<Address>,
    /// Set once by the constructor. `bps = 0` = this router charges nothing.
    pub fee: ProtocolFee,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Config,
    PendingController,
    /// Sum of all pending (unclaimed) balances of a token.
    Reserved(Address),
    /// Pending balance of (token, recipient).
    Pending(Address, Address),
}

pub fn bump_instance(e: &Env) {
    e.storage()
        .instance()
        .extend_ttl(INSTANCE_THRESHOLD, INSTANCE_BUMP);
}

pub fn get_config(e: &Env) -> RouterConfig {
    e.storage().instance().get(&DataKey::Config).unwrap()
}

pub fn set_config(e: &Env, config: &RouterConfig) {
    e.storage().instance().set(&DataKey::Config, config);
}

pub fn get_pending_controller(e: &Env) -> Option<Address> {
    e.storage().instance().get(&DataKey::PendingController)
}

pub fn set_pending_controller(e: &Env, pending: &Option<Address>) {
    match pending {
        Some(addr) => e.storage().instance().set(&DataKey::PendingController, addr),
        None => e.storage().instance().remove(&DataKey::PendingController),
    }
}

pub fn get_reserved(e: &Env, token: &Address) -> i128 {
    let key = DataKey::Reserved(token.clone());
    e.storage().persistent().get(&key).unwrap_or(0)
}

fn set_amount(e: &Env, key: &DataKey, amount: i128) {
    if amount == 0 {
        e.storage().persistent().remove(key);
    } else {
        e.storage().persistent().set(key, &amount);
        e.storage()
            .persistent()
            .extend_ttl(key, PENDING_THRESHOLD, PENDING_BUMP);
    }
}

pub fn get_pending(e: &Env, token: &Address, recipient: &Address) -> i128 {
    let key = DataKey::Pending(token.clone(), recipient.clone());
    e.storage().persistent().get(&key).unwrap_or(0)
}

/// Adds `delta` (may be negative) to a recipient's pending balance and to the
/// token's reserved total, keeping `reserved == Σ pending` as an invariant.
pub fn add_pending(
    e: &Env,
    token: &Address,
    recipient: &Address,
    delta: i128,
) -> Result<(), RouterError> {
    let pending = get_pending(e, token, recipient)
        .checked_add(delta)
        .ok_or(RouterError::Overflow)?;
    let reserved = get_reserved(e, token)
        .checked_add(delta)
        .ok_or(RouterError::Overflow)?;
    set_amount(e, &DataKey::Pending(token.clone(), recipient.clone()), pending);
    set_amount(e, &DataKey::Reserved(token.clone()), reserved);
    Ok(())
}

pub fn validate_fee(e: &Env, fee: &ProtocolFee) -> Result<(), RouterError> {
    if fee.bps > MAX_FEE_BPS {
        return Err(RouterError::FeeTooHigh);
    }
    if fee.treasury == e.current_contract_address() {
        return Err(RouterError::SelfRecipient);
    }
    Ok(())
}

pub fn validate_recipients(
    e: &Env,
    recipients: &Vec<Recipient>,
) -> Result<(), RouterError> {
    let n = recipients.len();
    if n == 0 || n > MAX_RECIPIENTS {
        return Err(RouterError::InvalidRecipientCount);
    }
    let me = e.current_contract_address();
    let mut total: u32 = 0;
    for i in 0..n {
        let r = recipients.get_unchecked(i);
        if r.share_bps == 0 {
            return Err(RouterError::ZeroShare);
        }
        if r.address == me {
            return Err(RouterError::SelfRecipient);
        }
        for j in (i + 1)..n {
            if recipients.get_unchecked(j).address == r.address {
                return Err(RouterError::DuplicateRecipient);
            }
        }
        total = total
            .checked_add(r.share_bps)
            .ok_or(RouterError::SharesMustTotal10000)?;
    }
    if total != BPS_DENOMINATOR {
        return Err(RouterError::SharesMustTotal10000);
    }
    Ok(())
}
