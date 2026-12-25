# Ramal

**One payment pays everyone.** A customer pays once, and the seller, the platform
and the partner each get their share in the same Stellar transaction.

```
                                  ┌─▶ seller       90%
buyer ──▶ your app ──▶ router ────┼─▶ marketplace  10%
                                  └─▶ Ramal   0.25% of the payment
             one transaction
```

> **Try it:** [ramal-five.vercel.app](https://ramal-five.vercel.app)
>
> **Status:** live on Stellar testnet. Tested, **not externally audited**. Don't
> route real money through it yet.

## Who it is for

Teams on Stellar whose payments belong to more than one party:

- **Marketplaces** that pay a seller and keep a commission.
- **Escrow and freelance platforms** that pay a whole team on release.
- **Apps with affiliates, royalties or revenue share.**

Today each of them writes and secures its own splitting contract. The hard part
is not the percentages. It is what happens when a wallet has no trustline, when a
unit is lost to rounding, or when someone edits the split after the client paid.
Ramal is that part, already built.

## How to run

You need Node 22.12 or later. The app uses contracts already deployed on testnet.

```bash
npm install && npm run dev      # http://localhost:5173
```

The website is at `/` and the product at `/app/`. Click **Sign in**, then **Try it with a test wallet** (created and funded for you,
nothing to install). Create a split, pay it, and see it in the dashboard. **Demos**,
in the sidebar, shows a shop and an escrow paying through one. There are no environment variables.

The app calls a router a **split**, which is the word its users understand. The
contracts and the SDK say **router**. Your wallet is your account: there is no
backend, and the dashboard is read from on-chain events, which the public testnet
RPC keeps for about a week.

Other commands:

```bash
npm run example                 # creates and pays a router with the SDK, on testnet
npm test                        # SDK tests

# Contracts: needs Rust, the wasm32v1-none target and the Stellar CLI
stellar contract build          # run first: the factory tests load the router Wasm
cargo test                      # 26 tests
./scripts/e2e-testnet.sh        # on-chain proof: escrow -> router -> 3 wallets (needs jq)
./scripts/deploy-testnet.sh     # your own deployment (TREASURY=G... FEE_BPS=25)
```

## Plug it in

**From an app**, with the TypeScript SDK in [`packages/sdk`](packages/sdk) (not on npm yet):

```ts
const ramal = new Ramal(testnet);
const { router } = await ramal.createRouter(signer, [
  { address: seller, percent: 90 },
  { address: marketplace, percent: 10 },
]);
await ramal.pay(signer, router, usdc, parseAmount("250"));
```

**From a contract**, transfer and then notify. This is the whole integration in
[`contracts/example-storefront`](contracts/example-storefront/src/lib.rs):

```rust
token.transfer(&buyer, &router, &price);
let _ = PaymentReceiverClient::new(&e, &router)
    .try_on_receive(&e.current_contract_address(), &token.address, &price);
```

**From an escrow**, set the router as the receiver. This needs an escrow that
calls the hook. The demo uses a Trustless Work escrow that we changed to call it.
That change is deployed on testnet and is not merged upstream.

### Why a hook?

Stellar tokens don't tell a contract that it received money, so a contract can't
react to a plain transfer. Ramal has three ways in:

| Path | Split happens | Used by |
|---|---|---|
| `pay(from, token, amount)` | in the same transaction | apps and wallets |
| `on_receive(from, token, amount)` | in the same transaction | contracts that pay a router |
| plain transfer + `distribute(token)` | when anyone calls `distribute` | everything else |

## Pricing and business model

**0.25% of each payment routed**, taken before the split. Creating a router costs
only the network fee.

- The fee is written into each router when it is created. No function can change
  it, for us or for anyone.
- The router contract rejects any fee above 1%.
- The factory has no admin. A new price means a new factory, and existing routers
  keep theirs.
- Integrators add their own commission by listing themselves as a recipient.
- If a router pays another router, each one charges its fee.

| Routed per month | Ramal earns |
|---|---|
| $100,000 | $250 |
| $1,000,000 | $2,500 |
| $10,000,000 | $25,000 |

The code is open source, so anyone can deploy a router with no fee. What the fee
pays for is the official factory: verified routers, a maintained SDK and, before
mainnet, an audit.

## What the contracts guarantee

| Guarantee | How | Test |
|---|---|---|
| A locked split can't change | `controller = None`, no upgrade function | `controller_can_update_then_lock` |
| One bad recipient can't block the others | `try_transfer`; the share is held for `claim` | `failing_recipient_is_held_and_others_still_paid` |
| Nothing is lost | shares round down, the last recipient gets the remainder | `every_unit_is_accounted_for` |
| The fee is capped and fixed | checked in the constructor, no setter | `router_refuses_a_fee_above_the_cap` |
| Calling the hook can't redirect funds | it uses the real balance and ignores the arguments | `on_receive_hook_distributes_and_never_fails` |

Splitting to the maximum of 16 recipients costs about 3.6M CPU instructions. The
network limit is 100M.

### Known limits

- No external audit yet.
- An **editable** router can be changed by its controller at any time. Payers
  should check that a router is locked and verified, as the app shows.
- XLM sent to an account that doesn't exist yet must be at least 1 XLM. Smaller
  shares are held until the account exists.
- Wallets should show the full authorization tree before signing a call that
  notifies an unknown receiver. Check `is_router` first.
- Tokens that charge a fee on transfer are not supported.

## On testnet

| Contract | Address |
|---|---|
| Router factory | `CABU36QB73X45ZL52XIO2U23LUDBTDVVYSDBLU4WGNSIWVARVYQLDOP5` |
| Example storefront | `CD4TG47T6QQXJD6ZSSNDQWKWAJZOY4YBKXO2XSBCVUEHEJSW5G2LAQYV` |
| Router used by the storefront | `CAO6AIVR4KMSU6QCXBENHZ2BOJM5ZQE3GDMCB27BCXQ5IJUDAAQYDTP6` |
| Escrow from the E2E run | `CC3S27TUT5SQEIM3WNSIGVPWY7L2KTVEOQGIX4ZZ26O7KMNFDAY3OOOW` |
| Router from the E2E run | `CATWJCEZ366POQCA4XG6TDYXBNWR7UYPPJ7CTR64VYC35Q7AORAGRBJ7` |

A payment through the SDK:
[`d39cd90a…1a26db1`](https://stellar.expert/explorer/testnet/tx/d39cd90a013c37b7ca504cce3272322f10c8dc192d7e5023a0df3a68b1a26db1).
All addresses are in [`deployment.testnet.json`](packages/sdk/src/deployment.testnet.json).

## What was built during Stellar Hacks: Full Orbit

A proof of concept existed before the submission period opened on December 14, 2026.

**Before (December 5–6):** the router and factory without fees, the receive hook
and an escrow change, a Spanish test UI, and 43 tests.

**During the hackathon:**

- Protocol fee: capped, fixed per router, isolated from failures, with a property
  test over random splits.
- TypeScript SDK, which the web app itself runs on, with tests and a runnable example.
- Example storefront: a third-party contract that plugs into a router.
- The product: landing page, wallet sign-in, a dashboard read from the chain, split
  checks for payers, pricing.
- New testnet deployment and an end-to-end script that covers the fee.

## Repository

| Path | What |
|---|---|
| `contracts/router` | Split, fee, held balances, controller and lock |
| `contracts/router-factory` | Deploys routers at predictable addresses; `is_router` |
| `contracts/example-storefront` | Example integration |
| `crates/payment-router-interface` | What another contract needs to integrate |
| `packages/sdk` | TypeScript SDK |
| `web` | Landing page and app |

## Next

1. External audit of the router and factory, then mainnet.
2. SDK on npm, and the hook proposed to Trustless Work.
3. A keeper that calls `distribute` for plain transfers.

## License

Apache-2.0.

The source of the escrow used in the demo is not in this repository. It derives from
[Trustless Work](https://github.com/Trustless-Work/trustlesswork-smart-contract-stellar),
which has no open source licence. Only its testnet deployment is used here.
