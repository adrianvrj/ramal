use payment_router::PaymentRouter;
use payment_router_interface::{ProtocolFee, Recipient};
use soroban_sdk::{
    testutils::Address as _,
    token::{StellarAssetClient, TokenClient},
    vec, Address, Env,
};

use crate::{Storefront, StorefrontClient};

const PRICE: i128 = 100_0000000;

fn token(e: &Env, buyer: &Address) -> Address {
    let sac = e.register_stellar_asset_contract_v2(Address::generate(e));
    StellarAssetClient::new(e, &sac.address()).mint(buyer, &PRICE);
    sac.address()
}

#[test]
fn a_sale_is_split_in_the_same_call() {
    let e = Env::default();
    e.mock_all_auths();
    let [buyer, seller, partner, treasury] = [(); 4].map(|_| Address::generate(&e));
    let token = token(&e, &buyer);
    let recipients = vec![
        &e,
        Recipient { address: seller.clone(), share_bps: 9000 },
        Recipient { address: partner.clone(), share_bps: 1000 },
    ];
    let fee = ProtocolFee { treasury: treasury.clone(), bps: 25 };
    let router = e.register(PaymentRouter, (None::<Address>, recipients, fee));
    let shop = e.register(Storefront, (router.clone(), token.clone(), PRICE));

    assert_eq!(StorefrontClient::new(&e, &shop).buy(&buyer), 1);

    let balance = |who: &Address| TokenClient::new(&e, &token).balance(who);
    assert_eq!(balance(&treasury), 2500000);
    assert_eq!(balance(&seller), 89_7750000);
    assert_eq!(balance(&partner), 9_9750000);
    assert_eq!(balance(&router), 0);
}

#[test]
fn a_plain_wallet_payout_still_works() {
    let e = Env::default();
    e.mock_all_auths();
    let [buyer, seller] = [(); 2].map(|_| Address::generate(&e));
    let token = token(&e, &buyer);
    let shop = e.register(Storefront, (seller.clone(), token.clone(), PRICE));
    StorefrontClient::new(&e, &shop).buy(&buyer);
    assert_eq!(TokenClient::new(&e, &token).balance(&seller), PRICE);
}
