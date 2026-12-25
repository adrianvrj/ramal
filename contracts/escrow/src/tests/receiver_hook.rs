//! End-to-end tests of the receiver hook with a real payment router: an escrow
//! release (or dispute resolution) is split to the router's recipients in the
//! same transaction, with nobody calling the router.
extern crate std;

use payment_router::{PaymentRouter, PaymentRouterClient};
use payment_router_interface::{ProtocolFee, Recipient};
use soroban_sdk::{
    contract, contractimpl, testutils::Address as _, vec, Address, Env, Map, String, Vec,
};

use super::helpers::{create_escrow_contract, create_usdc_token};
use crate::contract::EscrowContractClient;
use crate::storage::types::{Escrow, Flags, Milestone, Roles, Trustline};

const AMOUNT: i128 = 1_000_0000000; // 1,000 tokens (7 decimals)
const PLATFORM_FEE_BPS: u32 = 500; // 5%
// Trustless Work fee = 0.3%, platform = 5% -> receiver gets 94.7%.
const RECEIVER_NET: i128 = AMOUNT - AMOUNT * 30 / 10_000 - AMOUNT * 500 / 10_000;

/// A contract that doesn't implement the hook.
#[contract]
pub struct PlainContract;
#[contractimpl]
impl PlainContract {
    pub fn hello() -> u32 {
        1
    }
}

/// A contract whose hook always fails.
#[contract]
pub struct RevertingReceiver;
#[contractimpl]
impl RevertingReceiver {
    pub fn on_receive(_e: Env, _from: Address, _token: Address, _amount: i128) -> i128 {
        panic!("receiver refuses")
    }
}

struct Ctx<'a> {
    e: Env,
    escrow: EscrowContractClient<'a>,
    token: soroban_sdk::token::Client<'a>,
    roles: Roles,
    tw: Address,
}

fn router_with(e: &Env, shares: &[u32]) -> (PaymentRouterClient<'static>, std::vec::Vec<Address>) {
    router_with_fee(e, shares, ProtocolFee { treasury: Address::generate(e), bps: 0 })
}

fn router_with_fee(
    e: &Env,
    shares: &[u32],
    fee: ProtocolFee,
) -> (PaymentRouterClient<'static>, std::vec::Vec<Address>) {
    let addrs: std::vec::Vec<Address> = shares.iter().map(|_| Address::generate(e)).collect();
    let mut list: Vec<Recipient> = Vec::new(e);
    for (a, s) in addrs.iter().zip(shares) {
        list.push_back(Recipient {
            address: a.clone(),
            share_bps: *s,
        });
    }
    let id = e.register(PaymentRouter, (None::<Address>, list, fee));
    (PaymentRouterClient::new(e, &id), addrs)
}

fn funded_escrow<'a>(e: Env, receiver: Address, platform: Option<Address>) -> Ctx<'a> {
    e.mock_all_auths();
    let admin = Address::generate(&e);
    let (token, token_admin) = create_usdc_token(&e, &admin);
    let roles = Roles {
        approver: Address::generate(&e),
        service_provider: Address::generate(&e),
        platform: platform.unwrap_or_else(|| Address::generate(&e)),
        release_signer: Address::generate(&e),
        dispute_resolver: Address::generate(&e),
        receiver,
    };
    let escrow_props = Escrow {
        engagement_id: String::from_str(&e, "router-poc"),
        title: String::from_str(&e, "Router POC"),
        description: String::from_str(&e, "Escrow paying into a payment router"),
        roles: roles.clone(),
        amount: AMOUNT,
        platform_fee: PLATFORM_FEE_BPS,
        milestones: vec![
            &e,
            Milestone {
                description: String::from_str(&e, "Deliverable"),
                status: String::from_str(&e, "Pending"),
                evidence: String::from_str(&e, ""),
                approved: false,
            },
        ],
        flags: Flags {
            disputed: false,
            released: false,
            resolved: false,
        },
        trustline: Trustline {
            address: token.address.clone(),
        },
        receiver_memo: 0,
    };
    let escrow = create_escrow_contract(&e).client;
    escrow.initialize_escrow(&escrow_props);
    token_admin.mint(&roles.approver, &AMOUNT);
    escrow.fund_escrow(&roles.approver, &escrow_props, &AMOUNT);
    let tw = Address::generate(&e);
    Ctx {
        e,
        escrow,
        token,
        roles,
        tw,
    }
}

fn approve_and_release(c: &Ctx) {
    c.escrow.change_milestone_status(
        &0,
        &String::from_str(&c.e, "Completed"),
        &Some(String::from_str(&c.e, "ipfs://proof")),
        &c.roles.service_provider,
    );
    c.escrow.approve_milestone(&0, &c.roles.approver);
    c.escrow.release_funds(&c.roles.release_signer, &c.tw);
}

#[test]
fn release_into_router_is_split_in_the_same_transaction() {
    let e = Env::default();
    let (router, recipients) = router_with(&e, &[6000, 2500, 1500]);
    let c = funded_escrow(e, router.address.clone(), None);

    approve_and_release(&c);

    assert_eq!(c.token.balance(&c.escrow.address), 0);
    assert_eq!(c.token.balance(&router.address), 0, "router must not keep funds");
    assert_eq!(c.token.balance(&recipients[0]), RECEIVER_NET * 6000 / 10_000);
    assert_eq!(c.token.balance(&recipients[1]), RECEIVER_NET * 2500 / 10_000);
    let first_two = RECEIVER_NET * 6000 / 10_000 + RECEIVER_NET * 2500 / 10_000;
    assert_eq!(c.token.balance(&recipients[2]), RECEIVER_NET - first_two);
    assert_eq!(c.token.balance(&c.tw), AMOUNT * 30 / 10_000);
    assert_eq!(c.token.balance(&c.roles.platform), AMOUNT * 500 / 10_000);
}

#[test]
fn release_into_router_charges_the_protocol_fee_once() {
    let e = Env::default();
    let treasury = Address::generate(&e);
    let fee = ProtocolFee { treasury: treasury.clone(), bps: 25 };
    let (router, recipients) = router_with_fee(&e, &[6000, 4000], fee);
    let c = funded_escrow(e, router.address.clone(), None);

    approve_and_release(&c);

    let charged = RECEIVER_NET * 25 / 10_000;
    let net = RECEIVER_NET - charged;
    assert_eq!(c.token.balance(&treasury), charged);
    assert_eq!(c.token.balance(&recipients[0]), net * 6000 / 10_000);
    assert_eq!(c.token.balance(&recipients[1]), net - net * 6000 / 10_000);
    assert_eq!(c.token.balance(&router.address), 0);
}

#[test]
fn account_receiver_keeps_original_behavior() {
    let e = Env::default();
    let receiver = Address::generate(&e);
    let c = funded_escrow(e, receiver.clone(), None);
    approve_and_release(&c);
    assert_eq!(c.token.balance(&receiver), RECEIVER_NET);
}

#[test]
fn contract_without_hook_still_gets_paid() {
    let e = Env::default();
    let plain = e.register(PlainContract, ());
    let c = funded_escrow(e, plain.clone(), None);
    approve_and_release(&c);
    assert_eq!(c.token.balance(&plain), RECEIVER_NET);
    assert!(c.escrow.get_escrow().flags.released);
}

#[test]
fn reverting_hook_cannot_block_the_release() {
    let e = Env::default();
    let bad = e.register(RevertingReceiver, ());
    let c = funded_escrow(e, bad.clone(), None);
    approve_and_release(&c);
    assert_eq!(c.token.balance(&bad), RECEIVER_NET);
    assert!(c.escrow.get_escrow().flags.released);
}

#[test]
fn platform_fee_can_be_routed_too() {
    let e = Env::default();
    let (platform_router, partners) = router_with(&e, &[5000, 5000]);
    let receiver = Address::generate(&e);
    let c = funded_escrow(e, receiver.clone(), Some(platform_router.address.clone()));
    approve_and_release(&c);
    let platform_fee = AMOUNT * 500 / 10_000;
    assert_eq!(c.token.balance(&platform_router.address), 0);
    assert_eq!(c.token.balance(&partners[0]), platform_fee / 2);
    assert_eq!(c.token.balance(&partners[1]), platform_fee / 2);
    assert_eq!(c.token.balance(&receiver), RECEIVER_NET);
}

#[test]
fn dispute_resolution_into_router_is_split() {
    let e = Env::default();
    let receiver = Address::generate(&e);
    let c = funded_escrow(e, receiver, None);
    let (router, recipients) = router_with(&c.e, &[5000, 5000]);
    let other = Address::generate(&c.e);

    c.escrow.dispute_escrow(&c.roles.approver);
    let mut distributions: Map<Address, i128> = Map::new(&c.e);
    distributions.set(router.address.clone(), AMOUNT / 2);
    distributions.set(other.clone(), AMOUNT / 2);
    c.escrow
        .resolve_dispute(&c.roles.dispute_resolver, &c.tw, &distributions);

    let net = |x: i128| x - x * 30 / 10_000 - x * 500 / 10_000;
    assert_eq!(c.token.balance(&router.address), 0);
    assert_eq!(c.token.balance(&recipients[0]), net(AMOUNT / 2) / 2);
    assert_eq!(
        c.token.balance(&recipients[0]) + c.token.balance(&recipients[1]),
        net(AMOUNT / 2)
    );
    assert_eq!(c.token.balance(&other), net(AMOUNT / 2));
}

#[test]
fn release_with_max_size_router_fits_budget() {
    let e = Env::default();
    let shares: std::vec::Vec<u32> = (0..payment_router::MAX_RECIPIENTS)
        .map(|i| if i == 0 { 10_000 - 15 * 625 } else { 625 })
        .collect();
    let (router, recipients) = router_with(&e, &shares);
    let c = funded_escrow(e, router.address.clone(), None);
    c.escrow.change_milestone_status(
        &0,
        &String::from_str(&c.e, "Completed"),
        &None,
        &c.roles.service_provider,
    );
    c.escrow.approve_milestone(&0, &c.roles.approver);

    c.e.cost_estimate().budget().reset_default();
    c.escrow.release_funds(&c.roles.release_signer, &c.tw);
    let cpu = c.e.cost_estimate().budget().cpu_instruction_cost();
    std::println!("release + route to 16 recipients: {} cpu instructions", cpu);
    assert!(cpu < 40_000_000);
    assert!(c.token.balance(&recipients[15]) > 0);
}
