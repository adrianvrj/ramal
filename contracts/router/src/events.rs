use payment_router_interface::Recipient;
use soroban_sdk::{contractevent, Address, Vec};

/// A payer notified the router through the `on_receive` hook.
#[contractevent(topics = ["router_received"], data_format = "vec")]
pub struct Received {
    #[topic]
    pub token: Address,
    pub from: Address,
    pub amount: i128,
}

/// One distribution finished. `total` = paid + held + fee.
#[contractevent(topics = ["router_distributed"], data_format = "vec")]
pub struct Distributed {
    #[topic]
    pub token: Address,
    pub total: i128,
    pub paid: i128,
    pub held: i128,
    pub fee: i128,
}

/// The protocol fee of one distribution was sent to the treasury.
#[contractevent(topics = ["router_fee"], data_format = "vec")]
pub struct FeePaid {
    #[topic]
    pub token: Address,
    #[topic]
    pub treasury: Address,
    pub amount: i128,
}

/// A recipient got its share.
#[contractevent(topics = ["router_paid"], data_format = "vec")]
pub struct Paid {
    #[topic]
    pub token: Address,
    #[topic]
    pub recipient: Address,
    pub amount: i128,
}

/// A recipient couldn't receive; its share is kept as a pending balance.
#[contractevent(topics = ["router_held"], data_format = "vec")]
pub struct Held {
    #[topic]
    pub token: Address,
    #[topic]
    pub recipient: Address,
    pub amount: i128,
}

/// A pending balance was claimed.
#[contractevent(topics = ["router_claimed"], data_format = "vec")]
pub struct Claimed {
    #[topic]
    pub token: Address,
    #[topic]
    pub recipient: Address,
    pub amount: i128,
}

#[contractevent(topics = ["router_recipients"], data_format = "vec")]
pub struct RecipientsUpdated {
    pub recipients: Vec<Recipient>,
}

#[contractevent(topics = ["router_ctrl_proposed"], data_format = "single-value")]
pub struct ControllerProposed {
    pub pending: Address,
}

#[contractevent(topics = ["router_ctrl_changed"], data_format = "single-value")]
pub struct ControllerChanged {
    pub controller: Option<Address>,
}
