# Escrow

The single-release escrow of [Trustless Work](https://github.com/Trustless-Work/trustlesswork-smart-contract-stellar)
(commit `ec41825`), used and modified with their permission. It is not an official
Trustless Work release, and the Apache-2.0 licence of this repository doesn't cover it.

**What we added:** after the escrow has moved the money, it calls
`on_receive(from, token, amount)` on each contract that received some.

| File | Change |
|---|---|
| `src/modules/receiver_hook.rs` | New. Makes the call, and never fails the payout |
| `src/core/escrow.rs` | Calls it at the end of a release |
| `src/modules/fee/distribution.rs` | Calls it after a dispute or a withdrawal is paid |
| `src/events/handler.rs` | New event, `tw_rcv_hook` |
| `src/tests/receiver_hook.rs` | New. 8 tests |

Everything else is their code as it was. Their fee address is not notified.
