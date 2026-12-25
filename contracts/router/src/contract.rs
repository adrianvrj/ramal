use payment_router_interface::{ProtocolFee, Recipient, BPS_DENOMINATOR};
use soroban_sdk::{contract, contractimpl, token::TokenClient, Address, Env, Vec};

use crate::error::RouterError;
use crate::events::{
    Claimed, ControllerChanged, ControllerProposed, Distributed, FeePaid, Held, Paid,
    Received, RecipientsUpdated,
};
use crate::storage::{self, RouterConfig};

pub const VERSION: u32 = 2;

#[contract]
pub struct PaymentRouter;

#[contractimpl]
impl PaymentRouter {
    /// `controller = None` creates a locked (immutable) router. That is the
    /// recommended setting when the router is an escrow receiver: the payer
    /// can verify on-chain who gets paid, and nobody can change it.
    ///
    /// `fee` is fixed here for the life of the router: not even the controller
    /// or the factory can change it afterwards.
    pub fn __constructor(
        e: Env,
        controller: Option<Address>,
        recipients: Vec<Recipient>,
        fee: ProtocolFee,
    ) -> Result<(), RouterError> {
        storage::validate_recipients(&e, &recipients)?;
        storage::validate_fee(&e, &fee)?;
        storage::set_config(
            &e,
            &RouterConfig {
                recipients,
                controller,
                fee,
            },
        );
        storage::bump_instance(&e);
        Ok(())
    }

    ////////////////////////
    // Routing
    ////////////////////////

    /// Receive hook (see `payment-router-interface`). Called by a payer after
    /// transferring funds here; splits the router's whole available balance of
    /// `token`. `from` and `amount` are only recorded in the event: anyone can
    /// call this, and it only ever pays the configured recipients.
    pub fn on_receive(e: Env, from: Address, token: Address, amount: i128) -> i128 {
        Received {
            token: token.clone(),
            from,
            amount,
        }
        .publish(&e);
        // Never fail the payer's transaction: an error here would only
        // be swallowed by its try_invoke anyway.
        Self::distribute_inner(&e, &token).unwrap_or(0)
    }

    /// Splits the router's available balance of `token`. Permissionless: it is
    /// the fallback for funds that arrived by a plain transfer.
    pub fn distribute(e: Env, token: Address) -> Result<i128, RouterError> {
        Self::distribute_inner(&e, &token)
    }

    /// Pays through the router: pulls `amount` from `from` and splits it in the
    /// same transaction.
    pub fn pay(e: Env, from: Address, token: Address, amount: i128) -> Result<i128, RouterError> {
        if amount <= 0 {
            return Err(RouterError::InvalidAmount);
        }
        from.require_auth();
        TokenClient::new(&e, &token).transfer(&from, &e.current_contract_address(), &amount);
        Self::distribute_inner(&e, &token)
    }

    /// Sends a recipient its pending balance of `token`. Permissionless (it
    /// can only pay the recipient itself), so a relayer can retry once the
    /// recipient fixes its trustline. Reverts if the transfer still fails.
    pub fn claim(e: Env, token: Address, recipient: Address) -> Result<i128, RouterError> {
        let amount = storage::get_pending(&e, &token, &recipient);
        if amount <= 0 {
            return Err(RouterError::NothingToClaim);
        }
        storage::add_pending(&e, &token, &recipient, -amount)?;
        TokenClient::new(&e, &token).transfer(&e.current_contract_address(), &recipient, &amount);
        storage::bump_instance(&e);
        Claimed {
            token,
            recipient,
            amount,
        }
        .publish(&e);
        Ok(amount)
    }

    ////////////////////////
    // Controller
    ////////////////////////

    /// Replaces the split. Funds already in the router are split under the
    /// new configuration on the next distribution, so a controller that wants
    /// to settle first should call `distribute` in the same transaction.
    pub fn update_recipients(e: Env, recipients: Vec<Recipient>) -> Result<(), RouterError> {
        let mut config = storage::get_config(&e);
        let controller = config.controller.clone().ok_or(RouterError::Locked)?;
        controller.require_auth();
        storage::validate_recipients(&e, &recipients)?;
        config.recipients = recipients.clone();
        storage::set_config(&e, &config);
        storage::bump_instance(&e);
        RecipientsUpdated { recipients }.publish(&e);
        Ok(())
    }

    /// Step 1 of a controller handover. The new controller must accept.
    pub fn propose_controller(e: Env, new_controller: Address) -> Result<(), RouterError> {
        let config = storage::get_config(&e);
        let controller = config.controller.ok_or(RouterError::Locked)?;
        controller.require_auth();
        storage::set_pending_controller(&e, &Some(new_controller.clone()));
        ControllerProposed {
            pending: new_controller,
        }
        .publish(&e);
        Ok(())
    }

    /// Step 2 of a controller handover.
    pub fn accept_controller(e: Env) -> Result<(), RouterError> {
        let pending =
            storage::get_pending_controller(&e).ok_or(RouterError::NoPendingController)?;
        pending.require_auth();
        let mut config = storage::get_config(&e);
        config.controller = Some(pending.clone());
        storage::set_config(&e, &config);
        storage::set_pending_controller(&e, &None);
        ControllerChanged {
            controller: Some(pending),
        }
        .publish(&e);
        Ok(())
    }

    /// Renounces control forever: the split becomes immutable.
    pub fn lock(e: Env) -> Result<(), RouterError> {
        let mut config = storage::get_config(&e);
        let controller = config.controller.clone().ok_or(RouterError::Locked)?;
        controller.require_auth();
        config.controller = None;
        storage::set_config(&e, &config);
        storage::set_pending_controller(&e, &None);
        ControllerChanged { controller: None }.publish(&e);
        Ok(())
    }

    ////////////////////////
    // Views
    ////////////////////////

    pub fn get_config(e: Env) -> RouterConfig {
        storage::get_config(&e)
    }

    pub fn get_pending_controller(e: Env) -> Option<Address> {
        storage::get_pending_controller(&e)
    }

    /// Balance of `token` that the next distribution would split.
    pub fn distributable(e: Env, token: Address) -> i128 {
        let balance = TokenClient::new(&e, &token).balance(&e.current_contract_address());
        (balance - storage::get_reserved(&e, &token)).max(0)
    }

    pub fn pending(e: Env, token: Address, recipient: Address) -> i128 {
        storage::get_pending(&e, &token, &recipient)
    }

    /// Sum of all pending balances of `token`.
    pub fn reserved(e: Env, token: Address) -> i128 {
        storage::get_reserved(&e, &token)
    }

    /// Protocol fee charged if `amount` were distributed now.
    pub fn quote_fee(e: Env, amount: i128) -> i128 {
        fee_of(&storage::get_config(&e).fee, amount)
    }

    /// What each recipient would get if `amount` were distributed now, after
    /// the protocol fee: Σ preview + quote_fee == amount.
    pub fn preview(e: Env, amount: i128) -> Vec<(Address, i128)> {
        let config = storage::get_config(&e);
        let net = amount - fee_of(&config.fee, amount);
        let mut out = Vec::new(&e);
        for (r, share) in config.recipients.iter().zip(shares(&config.recipients, net).iter()) {
            out.push_back((r.address, share));
        }
        out
    }

    pub fn version() -> u32 {
        VERSION
    }
}

impl PaymentRouter {
    fn distribute_inner(e: &Env, token: &Address) -> Result<i128, RouterError> {
        storage::bump_instance(e);
        let me = e.current_contract_address();
        let client = TokenClient::new(e, token);
        let available = client.balance(&me) - storage::get_reserved(e, token);
        if available <= 0 {
            return Ok(0);
        }

        let config = storage::get_config(e);
        let fee = fee_of(&config.fee, available);
        if fee > 0 && Self::send_or_hold(e, &client, &config.fee.treasury, fee)? {
            FeePaid {
                token: token.clone(),
                treasury: config.fee.treasury.clone(),
                amount: fee,
            }
            .publish(e);
        }

        let amounts = shares(&config.recipients, available - fee);
        let mut paid: i128 = 0;
        let mut held: i128 = 0;

        for (r, amount) in config.recipients.iter().zip(amounts.iter()) {
            if amount <= 0 {
                continue;
            }
            if Self::send_or_hold(e, &client, &r.address, amount)? {
                paid += amount;
                Paid {
                    token: token.clone(),
                    recipient: r.address,
                    amount,
                }
                .publish(e);
            } else {
                held += amount;
            }
        }

        Distributed {
            token: token.clone(),
            total: available,
            paid,
            held,
            fee,
        }
        .publish(e);
        Ok(available)
    }

    /// Transfers `amount` to `to`, or keeps it as a pending balance if `to`
    /// can't receive (missing trustline, deauthorized, rejecting contract), so
    /// one bad address never blocks the others. A failed sub-call is rolled
    /// back by the host. Returns whether the transfer went through.
    fn send_or_hold(
        e: &Env,
        client: &TokenClient,
        to: &Address,
        amount: i128,
    ) -> Result<bool, RouterError> {
        let me = e.current_contract_address();
        if matches!(client.try_transfer(&me, to, &amount), Ok(Ok(()))) {
            return Ok(true);
        }
        storage::add_pending(e, &client.address, to, amount)?;
        Held {
            token: client.address.clone(),
            recipient: to.clone(),
            amount,
        }
        .publish(e);
        Ok(false)
    }
}

/// Fee on `amount`, rounded down (in favour of the recipients).
fn fee_of(fee: &ProtocolFee, amount: i128) -> i128 {
    amount.max(0) * fee.bps as i128 / BPS_DENOMINATOR as i128
}

/// Splits `amount` by basis points. Every share is rounded down and the last
/// recipient gets the rounding remainder, so Σ shares == amount exactly and no
/// dust is ever left behind.
fn shares(recipients: &Vec<Recipient>, amount: i128) -> Vec<i128> {
    let e = recipients.env();
    let mut out = Vec::new(e);
    if amount <= 0 {
        for _ in recipients.iter() {
            out.push_back(0);
        }
        return out;
    }
    let n = recipients.len();
    let mut assigned: i128 = 0;
    for (i, r) in recipients.iter().enumerate() {
        let share = if i as u32 == n - 1 {
            amount - assigned
        } else {
            // amount * bps fits in i128 for any token supply below ~1.7e34.
            amount * r.share_bps as i128 / BPS_DENOMINATOR as i128
        };
        assigned += share;
        out.push_back(share);
    }
    out
}
