use soroban_sdk::contracterror;

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum RouterError {
    /// No recipients, or more than `MAX_RECIPIENTS`.
    InvalidRecipientCount = 1,
    /// A recipient has a share of 0 bps.
    ZeroShare = 2,
    /// Shares don't add up to exactly 10_000 bps.
    SharesMustTotal10000 = 3,
    /// The same address appears twice.
    DuplicateRecipient = 4,
    /// The router itself can't be a recipient.
    SelfRecipient = 5,
    /// The router is locked: it has no controller and its split is immutable.
    Locked = 6,
    /// There is no pending controller to accept.
    NoPendingController = 7,
    /// Amount must be greater than zero.
    InvalidAmount = 8,
    /// The recipient has nothing to claim for this token.
    NothingToClaim = 9,
    /// Arithmetic overflow.
    Overflow = 10,
    /// The protocol fee is above `MAX_FEE_BPS`.
    FeeTooHigh = 11,
}
