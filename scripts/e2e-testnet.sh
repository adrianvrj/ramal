#!/usr/bin/env bash
# On-chain E2E on testnet: router via factory -> escrow with receiver=router ->
# fund -> complete -> approve -> release. Asserts the recipients were paid in
# the release transaction itself, with nobody calling the router.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"; cd "$ROOT"
N=testnet; ID="${IDENTITY:-router-poc-deployer}"; ME="$(stellar keys address "$ID")"
CFG=packages/sdk/src/deployment.testnet.json
FACTORY=$(jq -r .contracts.routerFactory $CFG); ESCROW_HASH=$(jq -r .wasmHashes.escrow $CFG)
XLM=$(jq -r '.tokens[0].contract' $CFG)
inv() { stellar contract invoke --source "$ID" --network $N "$@" 2>/dev/null; }
bal() { inv --id "$XLM" -- balance --id "$1" | tr -d '"'; }

for k in e2e-alice e2e-bob; do stellar keys address $k >/dev/null 2>&1 || stellar keys generate $k --network $N --fund >/dev/null; done
ALICE=$(stellar keys address e2e-alice); BOB=$(stellar keys address e2e-bob)
# Carol: key that does NOT exist on-chain. Since CAP-73 (protocol 26) a native
# XLM SAC transfer creates the account, so she is paid too. (A USDC split to an
# account without trustline would be held instead; see router tests.)
stellar keys generate e2e-carol --overwrite >/dev/null 2>&1
CAROL=$(stellar keys address e2e-carol)

echo "› Router 60% alice / 30% bob / 10% carol (account not created yet), locked"
SALT=$(openssl rand -hex 32)
ROUTER=$(inv --id "$FACTORY" -- create --creator "$ME" --salt "$SALT" \
  --recipients "[{\"address\":\"$ALICE\",\"share_bps\":6000},{\"address\":\"$BOB\",\"share_bps\":3000},{\"address\":\"$CAROL\",\"share_bps\":1000}]" | tr -d '"')
echo "  router $ROUTER"

echo "› Escrow (receiver = router, 100 XLM, platform fee 1%)"
ESCROW=$(stellar contract deploy --wasm-hash "$ESCROW_HASH" --source "$ID" --network $N 2>/dev/null)
PROPS=$(cat <<J
{"engagement_id":"e2e-$RANDOM","title":"Router E2E","description":"escrow -> router","amount":"1000000000","platform_fee":100,
"roles":{"approver":"$ME","service_provider":"$ME","platform":"$ME","release_signer":"$ME","dispute_resolver":"$ME","receiver":"$ROUTER"},
"milestones":[{"description":"Deliverable","status":"Pending","evidence":"","approved":false}],
"flags":{"disputed":false,"released":false,"resolved":false},"trustline":{"address":"$XLM"},"receiver_memo":0}
J
)
inv --id "$ESCROW" -- initialize_escrow --escrow_properties "$PROPS" >/dev/null
inv --id "$ESCROW" -- fund_escrow --signer "$ME" --expected_escrow "$PROPS" --amount 1000000000 >/dev/null
inv --id "$ESCROW" -- change_milestone_status --milestone_index 0 --new_status Completed --new_evidence '"ipfs://proof"' --service_provider "$ME" >/dev/null
inv --id "$ESCROW" -- approve_milestone --milestone_index 0 --approver "$ME" >/dev/null
A0=$(bal $ALICE); B0=$(bal $BOB)

echo "› release_funds (the ONLY action — nobody touches the router)"
stellar contract invoke --source "$ID" --network $N --id "$ESCROW" -- release_funds --release_signer "$ME" --trustless_work_address "$ME" 2>&1 | grep -iE "router_|tw_rcv_hook" | sed 's/^/  /' | head -8
A1=$(bal $ALICE); B1=$(bal $BOB)
RECEIVED=$((1000000000 - 1000000000*30/10000 - 1000000000*100/10000))
FEE=$((RECEIVED * $(jq -r .fee.bps $CFG) / 10000)); NET=$((RECEIVED - FEE))
echo "  router received     $RECEIVED"
echo "  protocol fee        $FEE"
echo "  alice  +$((A1-A0))  (expected $((NET*6000/10000)))"
echo "  bob    +$((B1-B0))  (expected $((NET*3000/10000)))"
echo "  carol  +$(bal $CAROL)  (account created by the transfer), held: $(inv --id "$ROUTER" -- pending --token "$XLM" --recipient "$CAROL")"
echo "  router balance: $(bal $ROUTER) / reserved: $(inv --id "$ROUTER" -- reserved --token "$XLM")"
[ $((A1-A0)) -eq $((NET*6000/10000)) ] && [ $((B1-B0)) -eq $((NET*3000/10000)) ] || { echo "✗ E2E FAILED"; exit 1; }
echo "✓ E2E OK  escrow=$ESCROW router=$ROUTER"
