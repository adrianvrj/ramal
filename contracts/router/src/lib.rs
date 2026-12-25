#![no_std]
//! # Payment Router
//!
//! A router is a contract address that splits every payment it receives
//! between a fixed set of recipients (basis points), with no human action:
//!
//! - **Push on receive**: a payer that follows the `on_receive` hook convention
//!   (for example the patched Trustless Work escrow on release) triggers the
//!   split in the same transaction that delivers the funds.
//! - **Pay through the router**: `pay(from, token, amount)` pulls and splits
//!   atomically.
//! - **Permissionless fallback**: funds that arrive by a plain transfer can be
//!   split by anyone calling `distribute(token)`. It only ever sends to the
//!   configured recipients, so there is nothing to steal by calling it.
//!
//! A recipient that cannot receive (no trustline, deauthorized, a contract that
//! rejects the token) never blocks the others: its share is kept as a pending
//! balance it (or anyone, on its behalf) can `claim` later.

mod contract;
mod error;
mod events;
mod storage;

#[cfg(test)]
mod test;

pub use contract::{PaymentRouter, PaymentRouterClient};
pub use error::RouterError;
pub use payment_router_interface::{ProtocolFee, Recipient, BPS_DENOMINATOR, MAX_FEE_BPS};
pub use storage::{RouterConfig, MAX_RECIPIENTS};
