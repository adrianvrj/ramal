#![cfg(test)]
extern crate std;

use payment_router_interface::{ProtocolFee, Recipient, MAX_FEE_BPS};
use soroban_sdk::{
    testutils::{Address as _, Events as _, IssuerFlags},
    token::{StellarAssetClient, TokenClient},
    vec, Address, Env, Vec,
};

use crate::{PaymentRouter, PaymentRouterClient, RouterError, MAX_RECIPIENTS};

struct Setup<'a> {
    e: Env,
    token: TokenClient<'a>,
    sac: StellarAssetClient<'a>,
    router: PaymentRouterClient<'a>,
    recipients: std::vec::Vec<Address>,
    controller: Address,
}

fn recips(e: &Env, list: &[(&Address, u32)]) -> Vec<Recipient> {
    let mut v = Vec::new(e);
    for (a, bps) in list {
        v.push_back(Recipient {
            address: (*a).clone(),
            share_bps: *bps,
        });
    }
    v
}

fn setup<'a>(shares: &[u32], locked: bool) -> Setup<'a> {
    setup_with_fee(shares, locked, 0).0
}

/// Same as `setup`, with a protocol fee. Also returns the treasury.
fn setup_with_fee<'a>(shares: &[u32], locked: bool, fee_bps: u32) -> (Setup<'a>, Address) {
    let e = Env::default();
    e.mock_all_auths();
    let issuer = Address::generate(&e);
    let sac_contract = e.register_stellar_asset_contract_v2(issuer);
    // Revocable, so tests can deauthorize a recipient (stands in for a
    // recipient without a trustline).
    sac_contract.issuer().set_flag(IssuerFlags::RevocableFlag);
    let token = TokenClient::new(&e, &sac_contract.address());
    let sac = StellarAssetClient::new(&e, &sac_contract.address());

    let recipients: std::vec::Vec<Address> =
        shares.iter().map(|_| Address::generate(&e)).collect();
    let list: std::vec::Vec<(&Address, u32)> =
        recipients.iter().zip(shares.iter().copied()).collect();
    let controller = Address::generate(&e);
    let ctrl = if locked { None } else { Some(controller.clone()) };
    let treasury = Address::generate(&e);
    let fee = ProtocolFee { treasury: treasury.clone(), bps: fee_bps };
    let id = e.register(PaymentRouter, (ctrl, recips(&e, &list), fee));
    let router = PaymentRouterClient::new(&e, &id);
    let s = Setup {
        e,
        token,
        sac,
        router,
        recipients,
        controller,
    };
    (s, treasury)
}

#[test]
fn distribute_splits_by_bps() {
    let s = setup(&[5000, 3000, 2000], true);
    s.sac.mint(&s.router.address, &1_000_0000000);
    let total = s.router.distribute(&s.token.address);
    assert_eq!(total, 1_000_0000000);
    assert_eq!(s.token.balance(&s.recipients[0]), 500_0000000);
    assert_eq!(s.token.balance(&s.recipients[1]), 300_0000000);
    assert_eq!(s.token.balance(&s.recipients[2]), 200_0000000);
    assert_eq!(s.token.balance(&s.router.address), 0);
}

#[test]
fn rounding_remainder_goes_to_last_recipient() {
    let s = setup(&[3333, 3333, 3334], true);
    s.sac.mint(&s.router.address, &100);
    s.router.distribute(&s.token.address);
    assert_eq!(s.token.balance(&s.recipients[0]), 33);
    assert_eq!(s.token.balance(&s.recipients[1]), 33);
    assert_eq!(s.token.balance(&s.recipients[2]), 34);

    // A single stroop: nobody but the last recipient gets anything, no dust left.
    s.sac.mint(&s.router.address, &1);
    s.router.distribute(&s.token.address);
    assert_eq!(s.token.balance(&s.recipients[2]), 35);
    assert_eq!(s.token.balance(&s.router.address), 0);
}

#[test]
fn on_receive_hook_distributes_and_never_fails() {
    let s = setup(&[7000, 3000], true);
    let payer = Address::generate(&s.e);
    // Empty balance: returns 0 instead of failing.
    assert_eq!(s.router.on_receive(&payer, &s.token.address, &0), 0);

    s.sac.mint(&s.router.address, &10_000);
    // `amount` is informational: the router splits its real balance.
    let processed = s.router.on_receive(&payer, &s.token.address, &999_999);
    assert_eq!(processed, 10_000);
    assert_eq!(s.token.balance(&s.recipients[0]), 7_000);
    assert_eq!(s.token.balance(&s.recipients[1]), 3_000);
}

#[test]
fn pay_pulls_and_splits_atomically() {
    let s = setup(&[6000, 4000], true);
    let payer = Address::generate(&s.e);
    s.sac.mint(&payer, &5_000);
    s.router.pay(&payer, &s.token.address, &5_000);
    assert_eq!(s.token.balance(&payer), 0);
    assert_eq!(s.token.balance(&s.recipients[0]), 3_000);
    assert_eq!(s.token.balance(&s.recipients[1]), 2_000);
    assert_eq!(
        s.router.try_pay(&payer, &s.token.address, &0),
        Err(Ok(RouterError::InvalidAmount))
    );
}

#[test]
fn failing_recipient_is_held_and_others_still_paid() {
    let s = setup(&[5000, 5000], true);
    // Recipient 0 can't receive (stands in for a missing trustline).
    s.sac.set_authorized(&s.recipients[0], &false);
    s.sac.mint(&s.router.address, &1_000);

    s.router.distribute(&s.token.address);
    assert_eq!(s.token.balance(&s.recipients[0]), 0);
    assert_eq!(s.token.balance(&s.recipients[1]), 500);
    assert_eq!(s.router.pending(&s.token.address, &s.recipients[0]), 500);
    assert_eq!(s.router.reserved(&s.token.address), 500);
    // The held share stays in the router but is not distributable again.
    assert_eq!(s.token.balance(&s.router.address), 500);
    assert_eq!(s.router.distributable(&s.token.address), 0);
    assert_eq!(s.router.distribute(&s.token.address), 0);

    // While still blocked, a claim reverts and keeps the pending balance.
    assert!(s
        .router
        .try_claim(&s.token.address, &s.recipients[0])
        .is_err());
    assert_eq!(s.router.pending(&s.token.address, &s.recipients[0]), 500);

    // Once fixed, anyone can push the pending balance to the recipient.
    s.sac.set_authorized(&s.recipients[0], &true);
    assert_eq!(s.router.claim(&s.token.address, &s.recipients[0]), 500);
    assert_eq!(s.token.balance(&s.recipients[0]), 500);
    assert_eq!(s.router.reserved(&s.token.address), 0);
    assert_eq!(s.token.balance(&s.router.address), 0);
    assert_eq!(
        s.router.try_claim(&s.token.address, &s.recipients[0]),
        Err(Ok(RouterError::NothingToClaim))
    );
}

#[test]
fn new_funds_distribute_on_top_of_held_balance() {
    let s = setup(&[5000, 5000], true);
    s.sac.set_authorized(&s.recipients[0], &false);
    s.sac.mint(&s.router.address, &1_000);
    s.router.distribute(&s.token.address);
    s.sac.mint(&s.router.address, &200);
    assert_eq!(s.router.distributable(&s.token.address), 200);
    s.router.distribute(&s.token.address);
    assert_eq!(s.router.pending(&s.token.address, &s.recipients[0]), 600);
    assert_eq!(s.token.balance(&s.recipients[1]), 600);
}

#[test]
fn rejects_invalid_configs() {
    let e = Env::default();
    let a = Address::generate(&e);
    let b = Address::generate(&e);
    let cases: [(Vec<Recipient>, RouterError); 4] = [
        (Vec::new(&e), RouterError::InvalidRecipientCount),
        (recips(&e, &[(&a, 5000), (&b, 4000)]), RouterError::SharesMustTotal10000),
        (recips(&e, &[(&a, 10000), (&b, 0)]), RouterError::ZeroShare),
        (recips(&e, &[(&a, 5000), (&a, 5000)]), RouterError::DuplicateRecipient),
    ];
    let free = ProtocolFee { treasury: Address::generate(&e), bps: 0 };
    for (list, _expected) in cases {
        let res = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            e.register(PaymentRouter, (None::<Address>, list.clone(), free.clone()));
        }));
        assert!(res.is_err());
    }

    let s = setup(&[10000], false);
    let mut too_many = Vec::new(&s.e);
    for _ in 0..=MAX_RECIPIENTS {
        too_many.push_back(Recipient {
            address: Address::generate(&s.e),
            share_bps: 1,
        });
    }
    assert_eq!(
        s.router.try_update_recipients(&too_many),
        Err(Ok(RouterError::InvalidRecipientCount))
    );
    let me = recips(&s.e, &[(&s.router.address, 10000)]);
    assert_eq!(
        s.router.try_update_recipients(&me),
        Err(Ok(RouterError::SelfRecipient))
    );
}

#[test]
fn controller_can_update_then_lock() {
    let s = setup(&[10000], false);
    let x = Address::generate(&s.e);
    let y = Address::generate(&s.e);
    s.router
        .update_recipients(&recips(&s.e, &[(&x, 2500), (&y, 7500)]));
    assert_eq!(s.router.get_config().recipients.len(), 2);
    assert_eq!(s.router.get_config().controller, Some(s.controller.clone()));

    s.router.lock();
    assert_eq!(s.router.get_config().controller, None);
    assert_eq!(
        s.router.try_update_recipients(&recips(&s.e, &[(&x, 10000)])),
        Err(Ok(RouterError::Locked))
    );
    assert_eq!(s.router.try_lock(), Err(Ok(RouterError::Locked)));
}

#[test]
fn two_step_controller_handover() {
    let s = setup(&[10000], false);
    let next = Address::generate(&s.e);
    assert_eq!(
        s.router.try_accept_controller(),
        Err(Ok(RouterError::NoPendingController))
    );
    s.router.propose_controller(&next);
    assert_eq!(s.router.get_pending_controller(), Some(next.clone()));
    s.router.accept_controller();
    assert_eq!(s.router.get_config().controller, Some(next));
    assert_eq!(s.router.get_pending_controller(), None);
}

#[test]
fn locked_router_requires_no_auth_to_route() {
    // No mock_all_auths after setup: routing must work for any caller.
    let s = setup(&[5000, 5000], true);
    s.sac.mint(&s.router.address, &10);
    s.e.set_auths(&[]);
    s.router.distribute(&s.token.address);
    assert_eq!(s.token.balance(&s.recipients[0]), 5);
}

#[test]
fn preview_matches_distribution() {
    let s = setup(&[1234, 4321, 4445], true);
    let p = s.router.preview(&999_999);
    let mut sum = 0;
    for (_, v) in p.iter() {
        sum += v;
    }
    assert_eq!(sum, 999_999);
    s.sac.mint(&s.router.address, &999_999);
    s.router.distribute(&s.token.address);
    for (i, (_, v)) in p.iter().enumerate() {
        assert_eq!(s.token.balance(&s.recipients[i]), v);
    }
}

#[test]
fn emits_events() {
    let s = setup(&[5000, 5000], true);
    s.sac.mint(&s.router.address, &10);
    s.router.distribute(&s.token.address);
    // 2 x paid + 1 x distributed (mint/transfer events belong to the token).
    let router_events = s
        .e
        .events()
        .all()
        .filter_by_contract(&s.router.address);
    assert_eq!(router_events.events().len(), 3);
}

#[test]
fn budget_with_max_recipients() {
    let shares: std::vec::Vec<u32> = (0..MAX_RECIPIENTS)
        .map(|i| if i == 0 { 10000 - (MAX_RECIPIENTS - 1) * 625 } else { 625 })
        .collect();
    let (s, _) = setup_with_fee(&shares, true, 25);
    s.sac.mint(&s.router.address, &1_000_0000000);
    s.e.cost_estimate().budget().reset_default();
    s.router.distribute(&s.token.address);
    let cpu = s.e.cost_estimate().budget().cpu_instruction_cost();
    std::println!("distribute to {} recipients: {} cpu instructions", MAX_RECIPIENTS, cpu);
    // Network tx limit is 100M instructions; keep a wide safety margin.
    assert!(cpu < 40_000_000, "too expensive: {}", cpu);
    let _ = vec![&s.e, 0u32];
}

////////////////////////
// Protocol fee
////////////////////////

#[test]
fn fee_is_taken_before_the_split() {
    let (s, treasury) = setup_with_fee(&[6000, 4000], true, 25);
    s.sac.mint(&s.router.address, &1_000_0000000);
    assert_eq!(s.router.distribute(&s.token.address), 1_000_0000000);
    assert_eq!(s.token.balance(&treasury), 2_5000000);
    assert_eq!(s.token.balance(&s.recipients[0]), 598_5000000);
    assert_eq!(s.token.balance(&s.recipients[1]), 399_0000000);
    assert_eq!(s.token.balance(&s.router.address), 0);
}

#[test]
fn fee_rounds_down_so_tiny_payments_are_free() {
    let (s, treasury) = setup_with_fee(&[5000, 5000], true, 25);
    s.sac.mint(&s.router.address, &399);
    s.router.distribute(&s.token.address);
    assert_eq!(s.token.balance(&treasury), 0);
    s.sac.mint(&s.router.address, &400);
    s.router.distribute(&s.token.address);
    assert_eq!(s.token.balance(&treasury), 1);
}

#[test]
fn router_refuses_a_fee_above_the_cap() {
    let e = Env::default();
    let fee = |bps| ProtocolFee { treasury: Address::generate(&e), bps };
    let list = recips(&e, &[(&Address::generate(&e), 10_000)]);
    e.register(PaymentRouter, (None::<Address>, list.clone(), fee(MAX_FEE_BPS)));
    let over = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        e.register(PaymentRouter, (None::<Address>, list.clone(), fee(MAX_FEE_BPS + 1)));
    }));
    assert!(over.is_err());
}

#[test]
fn updating_recipients_keeps_the_fee() {
    let (s, treasury) = setup_with_fee(&[10_000], false, 25);
    let before = s.router.get_config().fee;
    s.router
        .update_recipients(&recips(&s.e, &[(&Address::generate(&s.e), 10_000)]));
    s.router.lock();
    assert_eq!(s.router.get_config().fee, before);
    assert_eq!(before, ProtocolFee { treasury, bps: 25 });
}

#[test]
fn blocked_treasury_never_blocks_recipients() {
    let (s, treasury) = setup_with_fee(&[5000, 5000], true, 100);
    s.sac.set_authorized(&treasury, &false);
    s.sac.mint(&s.router.address, &1_000);
    s.router.distribute(&s.token.address);
    assert_eq!(s.token.balance(&s.recipients[0]), 495);
    assert_eq!(s.token.balance(&s.recipients[1]), 495);
    assert_eq!(s.router.pending(&s.token.address, &treasury), 10);
    // A held fee is not charged or split a second time.
    assert_eq!(s.router.distribute(&s.token.address), 0);
    s.sac.set_authorized(&treasury, &true);
    assert_eq!(s.router.claim(&s.token.address, &treasury), 10);
    assert_eq!(s.token.balance(&s.router.address), 0);
}

/// Property test over pseudo-random splits, fees and amounts: every unit that
/// comes in goes out, and `preview` + `quote_fee` say exactly where.
#[test]
fn every_unit_is_accounted_for() {
    let mut seed: u64 = 0x5EED;
    let mut next = |max: u64| {
        seed ^= seed << 13;
        seed ^= seed >> 7;
        seed ^= seed << 17;
        seed % max
    };
    for _ in 0..60 {
        let n = 1 + next(MAX_RECIPIENTS as u64) as u32;
        let mut left = 10_000u32;
        let mut shares = std::vec::Vec::new();
        for i in 0..n {
            let rest = n - i - 1;
            let share = if rest == 0 { left } else { 1 + next((left - rest) as u64) as u32 };
            left -= share;
            shares.push(share);
        }
        let (s, treasury) = setup_with_fee(&shares, true, next(MAX_FEE_BPS as u64 + 1) as u32);
        let amount = 1 + next(10_000_000_000_000) as i128;

        let quoted = s.router.quote_fee(&amount);
        let preview = s.router.preview(&amount);
        s.sac.mint(&s.router.address, &amount);
        s.router.distribute(&s.token.address);

        assert_eq!(s.token.balance(&treasury), quoted);
        let mut out = quoted;
        for (address, expected) in preview.iter() {
            assert_eq!(s.token.balance(&address), expected);
            out += expected;
        }
        assert_eq!(out, amount);
        assert_eq!(s.token.balance(&s.router.address), 0);
    }
}
