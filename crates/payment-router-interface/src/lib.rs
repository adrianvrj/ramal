#![no_std]
//! # Payment Router interface
//!
//! Three pieces any Soroban contract can depend on:
//!
//! 1. [`PaymentReceiver`]: the *receive hook*. SEP-41 tokens have no
//!    `on_transfer` callback, so a contract that receives funds is not told
//!    about it. A payer that wants to trigger on-chain logic in the receiver
//!    (an escrow releasing, a payroll contract, a marketplace, ...) transfers the
//!    tokens first and then calls `on_receive` on the receiver.
//!
//!    Rules for payers:
//!    - Transfer first, notify second (the hook must never be trusted to pull).
//!    - Call the hook with `try_invoke_contract` and only when the receiver is a
//!      Wasm contract, so a receiver that doesn't implement it (or fails) never
//!      blocks the payment.
//!
//!    Rules for receivers:
//!    - `amount` and `from` are informational. Anyone can call the hook, so a
//!      receiver must act on its real token balance, never on the arguments.
//!    - The hook should not fail on an empty balance: return 0 instead.
//!
//! 2. [`Recipient`]: the split entry used by the router and its factory.
//!
//! 3. [`ProtocolFee`]: the fee a router charges, fixed when it is created and
//!    capped by [`MAX_FEE_BPS`].

use soroban_sdk::{contractclient, contracttype, Address, Env};

/// Name of the hook function, for payers that use `try_invoke_contract`
/// without depending on this crate.
pub const ON_RECEIVE_FN: &str = "on_receive";

/// Basis-point denominator: 10_000 bps = 100%.
pub const BPS_DENOMINATOR: u32 = 10_000;

/// One split entry: `share_bps` of every distribution goes to `address`.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Recipient {
    pub address: Address,
    pub share_bps: u32,
}

/// Hard cap on the protocol fee: 100 bps = 1%. Enforced by the router itself,
/// so no factory can deploy a router that charges more.
pub const MAX_FEE_BPS: u32 = 100;

/// Fee taken from every distribution before the split. A router stores it at
/// construction and has no function to change it. `bps = 0` means free.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ProtocolFee {
    pub treasury: Address,
    pub bps: u32,
}

/// Receive hook. See the crate docs for the payer/receiver rules.
#[contractclient(name = "PaymentReceiverClient")]
pub trait PaymentReceiver {
    /// Called by a payer right after it transferred `amount` of `token` to this
    /// contract. Returns the amount the receiver processed.
    fn on_receive(env: Env, from: Address, token: Address, amount: i128) -> i128;
}
