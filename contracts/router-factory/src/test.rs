#![cfg(test)]
extern crate std;

use payment_router::PaymentRouterClient;
use payment_router_interface::{ProtocolFee, Recipient, MAX_FEE_BPS};
use soroban_sdk::{testutils::Address as _, token::StellarAssetClient, token::TokenClient, vec, Address, BytesN, Env};

use crate::{PaymentRouterFactory, PaymentRouterFactoryClient};

mod router_wasm {
    soroban_sdk::contractimport!(file = "../../target/wasm32v1-none/release/payment_router.wasm");
}

fn setup<'a>() -> (Env, PaymentRouterFactoryClient<'a>) {
    setup_with_fee(0)
}

fn setup_with_fee<'a>(bps: u32) -> (Env, PaymentRouterFactoryClient<'a>) {
    let e = Env::default();
    e.mock_all_auths();
    let hash = e.deployer().upload_contract_wasm(router_wasm::WASM);
    let id = e.register(PaymentRouterFactory, (hash, ProtocolFee { treasury: Address::generate(&e), bps }));
    let client = PaymentRouterFactoryClient::new(&e, &id);
    (e, client)
}

#[test]
fn creates_router_at_predicted_address_and_it_routes() {
    let (e, factory) = setup();
    let creator = Address::generate(&e);
    let a = Address::generate(&e);
    let b = Address::generate(&e);
    let salt = BytesN::from_array(&e, &[7; 32]);

    let predicted = factory.router_address(&creator, &salt);
    let recipients = vec![
        &e,
        Recipient { address: a.clone(), share_bps: 8000 },
        Recipient { address: b.clone(), share_bps: 2000 },
    ];
    let router = factory.create(&creator, &salt, &None, &recipients);
    assert_eq!(router, predicted);
    assert!(factory.is_router(&router));
    assert!(!factory.is_router(&a));

    let issuer = Address::generate(&e);
    let sac = e.register_stellar_asset_contract_v2(issuer);
    StellarAssetClient::new(&e, &sac.address()).mint(&router, &1000);
    PaymentRouterClient::new(&e, &router).distribute(&sac.address());
    let token = TokenClient::new(&e, &sac.address());
    assert_eq!(token.balance(&a), 800);
    assert_eq!(token.balance(&b), 200);
}

#[test]
fn same_salt_different_creators_do_not_collide() {
    let (e, factory) = setup();
    let salt = BytesN::from_array(&e, &[1; 32]);
    let c1 = Address::generate(&e);
    let c2 = Address::generate(&e);
    assert_ne!(factory.router_address(&c1, &salt), factory.router_address(&c2, &salt));
}

#[test]
fn invalid_split_fails_creation() {
    let (e, factory) = setup();
    let creator = Address::generate(&e);
    let recipients = vec![&e, Recipient { address: Address::generate(&e), share_bps: 9000 }];
    let salt = BytesN::from_array(&e, &[2; 32]);
    assert!(factory.try_create(&creator, &salt, &None, &recipients).is_err());
}

#[test]
fn routers_are_born_with_the_factory_fee() {
    let (e, factory) = setup_with_fee(25);
    let recipients = vec![&e, Recipient { address: Address::generate(&e), share_bps: 10_000 }];
    let salt = BytesN::from_array(&e, &[3; 32]);
    let router = factory.create(&Address::generate(&e), &salt, &None, &recipients);
    let config = PaymentRouterClient::new(&e, &router).get_config();
    assert_eq!(config.fee, factory.protocol_fee());
    assert_eq!(config.fee.bps, 25);
}

#[test]
#[should_panic]
fn factory_refuses_a_fee_above_the_cap() {
    setup_with_fee(MAX_FEE_BPS + 1);
}
