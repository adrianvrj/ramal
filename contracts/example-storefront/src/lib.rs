#![no_std]
//! Example integration: a shop that sells one item and pays whoever should be
//! paid through a router. It knows nothing about splits, fees or recipients.
//! It transfers to one address and notifies it.

use payment_router_interface::PaymentReceiverClient;
use soroban_sdk::{contract, contractimpl, contracttype, token::TokenClient, Address, Env};

#[contracttype]
#[derive(Clone)]
pub struct Shop {
    pub payout: Address,
    pub token: Address,
    pub price: i128,
}

#[contracttype]
enum DataKey {
    Shop,
    Sold,
}

#[contract]
pub struct Storefront;

#[contractimpl]
impl Storefront {
    pub fn __constructor(e: Env, payout: Address, token: Address, price: i128) {
        assert!(price > 0, "price must be positive");
        e.storage()
            .instance()
            .set(&DataKey::Shop, &Shop { payout, token, price });
    }

    /// Charges the buyer and pays `payout`. Returns the number of sales.
    pub fn buy(e: Env, buyer: Address) -> u32 {
        buyer.require_auth();
        let shop: Shop = e.storage().instance().get(&DataKey::Shop).unwrap();
        let sold: u32 = e.storage().instance().get(&DataKey::Sold).unwrap_or(0) + 1;
        e.storage().instance().set(&DataKey::Sold, &sold);

        // The whole integration: transfer, then notify. `try_` means a payout
        // address without the hook still gets paid.
        TokenClient::new(&e, &shop.token).transfer(&buyer, &shop.payout, &shop.price);
        let _ = PaymentReceiverClient::new(&e, &shop.payout).try_on_receive(
            &e.current_contract_address(),
            &shop.token,
            &shop.price,
        );
        sold
    }
}

#[cfg(test)]
mod test;
