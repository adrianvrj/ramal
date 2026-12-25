# Ramal

**One payment pays everyone.** A customer pays once, and the seller, the platform
and the partner each get their share in the same Stellar transaction.

**[Try it live](https://ramal-five.vercel.app)**, with a test wallet and nothing to install.

![A split in the Ramal dashboard: who gets paid, their shares and the latest payments](web/public/product.webp)

> **Status:** live on Stellar testnet. Tested, **not externally audited**. Don't
> route real money through it yet.

## The problem

A customer buys a $250 lamp from a marketplace. $225 belongs to the seller and
$25 to the marketplace. But the $250 lands in **one** wallet.

So the marketplace is holding someone else's money, and the seller is waiting for
a second payment. That payment can be late, wrong, or never sent. Add a courier
and an affiliate, and one sale becomes three debts.

This is how a lot of the internet gets paid:

- **Marketplaces made 62% of the world's online retail sales** in 2024, about
  $2.4 trillion. 81% of what they sold came from other sellers.
  [Euromonitor][euromonitor]
- **85% of freelancers are paid late** at least some of the time. [Remote][remote]

Stellar moves money in seconds, and more of it than ever: $11.4 billion in
stablecoin transfers in the second quarter of 2026, [a record][stellar-q2]. But a
transfer still has one receiver. Dividing it is left to each team, and that is
harder than it looks:

1. **One wallet can stop everybody's payment.** A wallet can't receive USDC until
   its owner has enabled it. Stellar's own [developer guide][payout-guide] warns that
   in a contract paying many people, "one recipient who can't receive stops every payout."
2. **Contracts don't know they were paid.** A Stellar token doesn't tell a contract
   that money arrived, so dividing it usually takes a second transaction that
   someone has to remember to send.
3. **The deal can change after the money is in.** If someone can edit the shares, the
   people waiting to be paid are trusting that person.

Every marketplace, escrow and creator app on Stellar meets these three problems,
and each one solves them alone, in a contract that holds other people's money.

## The solution

Ramal is that contract, built once for everyone. You say who gets what and
get one address. Money paid through it never stops at the platform:

```
                                  ┌─▶ seller       90%
buyer ──▶ your app ──▶ router ────┼─▶ marketplace  10%
                                  └─▶ Ramal   0.05% of the payment
             one transaction
```

| Without Ramal | With Ramal |
|---|---|
| The platform collects, then owes everyone | Everyone is paid in the customer's own transaction |
| One wallet that can't receive blocks the rest | The rest are paid, and that share is held until its owner can claim it |
| Shares can change after the client has paid | Lock the split and nobody can edit it, including us |
| You trust the platform's word on who gets what | Anyone can check the split on-chain before paying |
| Each team writes and secures its own contract | Two SDK calls from an app, or a transfer and one call from a contract |

It works like a building block. The same router takes a sale from a shop, a payment
from a wallet or the release of an escrow, and a router can pay another router.

### Who it is for

- **Marketplaces** that pay a seller and keep a commission.
- **Escrow and freelance platforms** that pay a whole team when the work is approved.
- **Apps with affiliates, royalties or revenue share.**

### What teams use today

| Option | What is still missing |
|---|---|
| Collect first and pay out later | The platform holds the money, and every payout is one more payment to send |
| Stripe Connect | Made for bank accounts and cards. Platforms that set their own prices pay [0.25% + 25¢ per payout, and $2 per active account each month][stripe] |
| Write your own contract | You carry the three problems above, and the risk of getting them wrong |
| [SoroSplits][sorosplits] | The closest project on Stellar, funded by its Community Fund. In its published design, an administrator starts each distribution. With Ramal, the payment itself does |

## Built on Trustless Work

We didn't want to write one more escrow. Stellar already has a good one:
[Trustless Work][trustless-work], which holds a client's money until the work is
approved. So we started from their contract, and ran into problem number 2.

When the work is approved, their escrow sends the money and finishes. If the
receiver is a person, that is all you need. If the receiver is a router, the money
arrives and **nothing tells the router to share it**. The team would still be waiting
for someone to send a second transaction.

It was missing one thing: a tap on the shoulder. We added it.

```
Trustless Work today    approve ──▶ escrow pays the router ──▶ someone has to trigger the split

With our change         approve ──▶ escrow pays the router ──▶ "you've been paid" ──▶ the whole team is paid
                        └──────────────────── one transaction ───────────────────┘
```

After the escrow has sent the money, it calls `on_receive` on each contract that
received some. That is the entire change, and it is careful with what was already there:

- **Nothing else moves.** The escrow's functions and stored data stay the same, and
  its 20 original tests still pass, untouched. We added 8 more, and one event that
  records the call. [See the exact change][escrow-change].
- **It can't block a payout.** The call comes last, when the money has already been
  delivered. If the receiver ignores it or fails, the release still goes through.
- **People don't notice.** Escrows that pay a normal wallet work exactly as before.

It isn't only for Ramal. With the same call, a treasury or a payroll contract could
react the moment an escrow pays it.

**See it work:** open **Demos** in the app and run the escrow. One approval pays the
whole team. The escrow is in [`contracts/escrow`](contracts/escrow), and building it gives
the same Wasm that is deployed on testnet. It is not an official Trustless Work release,
and our next step is to propose the change to them. The router, the factory and the SDK
are our own code.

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
cargo test                      # 54 tests
./scripts/e2e-testnet.sh        # on-chain proof: escrow -> router -> 3 wallets (needs jq)
./scripts/deploy-testnet.sh     # your own deployment (TREASURY=G... FEE_BPS=5)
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

**From an escrow**, set the router as the receiver. The escrow has to make the
`on_receive` call, like the [Trustless Work version we modified](#built-on-trustless-work).

### Why a hook?

Stellar tokens don't tell a contract that it received money, so a contract can't
react to a plain transfer. Ramal has three ways in:

| Path | Split happens | Used by |
|---|---|---|
| `pay(from, token, amount)` | in the same transaction | apps and wallets |
| `on_receive(from, token, amount)` | in the same transaction | contracts that pay a router |
| plain transfer + `distribute(token)` | when anyone calls `distribute` | everything else |

## Pricing and business model

**0.05% of each payment routed**, taken before the split. Creating a router costs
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
| $100,000 | $50 |
| $1,000,000 | $500 |
| $10,000,000 | $5,000 |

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
| Router factory | `CAUC5NDF6LZOPBQBLD237QP6MOFII2JL5ANEMRVGHVBQQP6KRGP2A2PU` |
| Example storefront | `CBSR6W72NWHZF4QSOXQSDMU5IQD2PPN5J5QU467EC6MAGFFUKDDOINV3` |
| Router used by the storefront | `CCFD6TXQSJTVQ4XIK6OQEBEOUL3PJ5IJC6Y6JDPENKQO636JQ7DKCS43` |
| Escrow from the E2E run | `CCN3BXDO53YND3BHNXQNDPDAEAARIH7ZOGNIQFSN76AVV66X65M6BSXZ` |
| Router from the E2E run | `CBOM5G2YD5OHTAASL5LGFEHE2GNEAPI6DCNAEPRSLI7BGGCPHE3SIWD5` |

A payment through the SDK:
[`50bc4959…3858220`](https://stellar.expert/explorer/testnet/tx/50bc495900d9b38bc9f596b210740130514aa6202c20c5f1a49b7e6be3858220).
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
| `contracts/escrow` | Trustless Work's escrow, plus the call that tells a contract it was paid |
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

The exception is [`contracts/escrow`](contracts/escrow), which comes from
[Trustless Work][trustless-work]. We use and modify it with their permission, and it is not
covered by this licence.

[euromonitor]: https://www.euromonitor.com/article/digital-disruptors-the-global-online-marketplace-landscape-in-2025
[remote]: https://remote.com/blog/contractor-management/reversing-late-payment-culture
[stellar-q2]: https://stellar.org/blog/foundation-news/q2-2026-what-stellar-was-built-for-has-arrived
[payout-guide]: https://developers.stellar.org/docs/build/guides/tokens/pay-out-from-a-contract
[stripe]: https://stripe.com/connect/pricing
[sorosplits]: https://communityfund.stellar.org/submissions/rec7WPgnHqLHBaH3E
[trustless-work]: https://github.com/Trustless-Work/trustlesswork-smart-contract-stellar
[escrow-change]: https://github.com/adrianvrj/ramal/commit/82aee067ea
