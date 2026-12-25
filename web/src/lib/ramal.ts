// The app is a normal consumer of the public SDK. What lives here is only what
// the UI needs on top of it: explorer links and the event feed.
import { Ramal, testnet } from "@ramal/sdk";
import { Asset, BASE_FEE, Operation, TransactionBuilder, scValToNative, type rpc, type xdr } from "@stellar/stellar-sdk";
import type { Signer } from "./wallet";

export const config = testnet;
export const ramal = new Ramal(testnet);
export const feePercent = config.fee.bps / 100;

const EXPLORER = "https://stellar.expert/explorer/testnet";
export const explorer = {
  tx: (hash: string) => `${EXPLORER}/tx/${hash}`,
  address: (id: string) => `${EXPLORER}/${id.startsWith("C") ? "contract" : "account"}/${id}`,
};

export const short = (a: string, n = 4) => (a.length > 2 * n + 3 ? `${a.slice(0, n)}…${a.slice(-n)}` : a);
export const pct = (bps: number) => `${(bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

/** Balance of an address, or 0 if its account or trustline doesn't exist yet. */
export const balanceOrZero = (token: string, holder: string) => ramal.balance(token, holder).catch(() => 0n);

export async function addTrustline(signer: Signer, code: string, issuer: string) {
  const source = await ramal.rpc.server.getAccount(signer.address);
  const tx = new TransactionBuilder(source, { fee: BASE_FEE, networkPassphrase: config.networkPassphrase })
    .addOperation(Operation.changeTrust({ asset: new Asset(code, issuer) }))
    .setTimeout(120)
    .build();
  return ramal.rpc.submit(signer, tx.toXDR());
}

export type ChainEvent = { id: string; contractId: string; at: Date; txHash: string; topics: unknown[]; name: string; value: unknown };

export async function eventsFor(contractIds: string[], fromLedger?: number): Promise<ChainEvent[]> {
  const { server } = ramal.rpc;
  // About two hours back unless the caller knows the ledger.
  const startLedger = fromLedger ?? Math.max((await server.getLatestLedger()).sequence - 1400, 1);
  const res = await server.getEvents({ startLedger, filters: [{ type: "contract", contractIds }], limit: 200 });
  return res.events.map(native);
}

export function native(ev: rpc.Api.EventResponse): ChainEvent {
  const topics = ev.topic.map(decode);
  return {
    id: ev.id,
    contractId: ev.contractId?.contractId() ?? "",
    at: new Date(ev.ledgerClosedAt),
    txHash: ev.txHash,
    topics,
    name: typeof topics[0] === "string" ? topics[0] : "event",
    value: decode(ev.value),
  };
}

function decode(v: xdr.ScVal): unknown {
  try {
    return scValToNative(v);
  } catch {
    return "?";
  }
}
