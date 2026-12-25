#!/usr/bin/env bash
# Builds and deploys Ramal to Stellar testnet, then writes the addresses
# the SDK and the web app read (packages/sdk/src/deployment.testnet.json).
#
#   ./scripts/deploy-testnet.sh            # uses/creates identity "router-poc-deployer"
#   IDENTITY=my-key TREASURY=G... FEE_BPS=25 ./scripts/deploy-testnet.sh
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
NETWORK="testnet"
IDENTITY="${IDENTITY:-router-poc-deployer}"
WASM_DIR="$ROOT/target/wasm32v1-none/release"
OUT="$ROOT/packages/sdk/src/deployment.testnet.json"
# Protocol fee for routers from this factory. It can never change afterwards.
FEE_BPS="${FEE_BPS:-25}"
# Circle's testnet USDC issuer.
USDC_ISSUER="GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"

cd "$ROOT"

if ! stellar keys address "$IDENTITY" >/dev/null 2>&1; then
  echo "› Creating and funding identity $IDENTITY"
  stellar keys generate "$IDENTITY" --network "$NETWORK" --fund
fi
ADMIN="$(stellar keys address "$IDENTITY")"
TREASURY="${TREASURY:-$ADMIN}"
echo "› Deployer: $ADMIN"
echo "› Fee: $FEE_BPS bps to $TREASURY"

echo "› Building contracts"
stellar contract build >/dev/null

upload() {
  stellar contract upload --wasm "$WASM_DIR/$1" --source "$IDENTITY" --network "$NETWORK" 2>/dev/null
}

echo "› Uploading Wasm"
# The demo escrow is already uploaded to testnet. Its source is not in this repository.
ESCROW_HASH="$(jq -r .wasmHashes.escrow "$OUT")"
ROUTER_HASH="$(upload payment_router.wasm)"
echo "  escrow  $ESCROW_HASH"
echo "  router  $ROUTER_HASH"

echo "› Deploying router factory"
FACTORY_ID="$(stellar contract deploy --wasm "$WASM_DIR/payment_router_factory.wasm" \
  --source "$IDENTITY" --network "$NETWORK" --alias router-factory 2>/dev/null \
  -- --router_wasm_hash "$ROUTER_HASH" --fee "{\"treasury\":\"$TREASURY\",\"bps\":$FEE_BPS}")"
echo "  factory $FACTORY_ID"

echo "› Deploying escrow deployer instance (Trustless Work deploy pattern)"
ESCROW_DEPLOYER_ID="$(stellar contract deploy --wasm-hash "$ESCROW_HASH" \
  --source "$IDENTITY" --network "$NETWORK" --alias escrow-deployer 2>/dev/null)"
echo "  escrow deployer $ESCROW_DEPLOYER_ID"

XLM_SAC="$(stellar contract id asset --asset native --network "$NETWORK")"
USDC_SAC="$(stellar contract id asset --asset "USDC:$USDC_ISSUER" --network "$NETWORK")"
# Make sure the USDC SAC exists on testnet (no-op error if already deployed).
stellar contract asset deploy --asset "USDC:$USDC_ISSUER" --source "$IDENTITY" \
  --network "$NETWORK" >/dev/null 2>&1 || true

echo "› Deploying the example storefront, paid through a 90/10 router"
for k in e2e-alice e2e-bob; do
  stellar keys address "$k" >/dev/null 2>&1 || stellar keys generate "$k" --network "$NETWORK" --fund >/dev/null
done
SHOP_ROUTER="$(stellar contract invoke --id "$FACTORY_ID" --source "$IDENTITY" --network "$NETWORK" 2>/dev/null -- create \
  --creator "$ADMIN" --salt "$(openssl rand -hex 32)" \
  --recipients "[{\"address\":\"$(stellar keys address e2e-alice)\",\"share_bps\":9000},{\"address\":\"$(stellar keys address e2e-bob)\",\"share_bps\":1000}]" | tr -d '"')"
STOREFRONT_ID="$(stellar contract deploy --wasm "$WASM_DIR/example_storefront.wasm" \
  --source "$IDENTITY" --network "$NETWORK" 2>/dev/null \
  -- --payout "$SHOP_ROUTER" --token "$XLM_SAC" --price 100000000)"
echo "  storefront $STOREFRONT_ID (router $SHOP_ROUTER)"

mkdir -p "$(dirname "$OUT")"
cat > "$OUT" <<JSON
{
  "network": "testnet",
  "rpcUrl": "https://soroban-testnet.stellar.org",
  "horizonUrl": "https://horizon-testnet.stellar.org",
  "networkPassphrase": "Test SDF Network ; September 2015",
  "friendbotUrl": "https://friendbot.stellar.org",
  "deployer": "$ADMIN",
  "contracts": {
    "routerFactory": "$FACTORY_ID",
    "escrowDeployer": "$ESCROW_DEPLOYER_ID",
    "storefront": "$STOREFRONT_ID",
    "storefrontRouter": "$SHOP_ROUTER"
  },
  "wasmHashes": {
    "escrow": "$ESCROW_HASH",
    "router": "$ROUTER_HASH"
  },
  "fee": { "treasury": "$TREASURY", "bps": $FEE_BPS },
  "tokens": [
    { "symbol": "XLM", "contract": "$XLM_SAC", "decimals": 7, "native": true },
    { "symbol": "USDC", "contract": "$USDC_SAC", "decimals": 7, "issuer": "$USDC_ISSUER" }
  ],
  "deployedAt": "$(date -u +%Y-%m-%dT%H:%M:%SZ)"
}
JSON
echo "✓ Wrote $OUT"
