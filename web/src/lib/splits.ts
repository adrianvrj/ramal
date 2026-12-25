// The splits a wallet created and what went through them. There is no backend:
// the list comes from the factory's events, the network keeps about a week of
// them, and this browser remembers older ones. Names exist only in this browser.
import { nativeToScVal, xdr } from "@stellar/stellar-sdk";
import type { RouterInfo } from "@ramal/sdk";
import { config, native, ramal, type ChainEvent } from "./ramal";

const read = <T,>(key: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "") as T;
  } catch {
    return fallback;
  }
};

const NAMES_KEY = "ramal:split-names";
const listKey = (wallet: string) => `ramal:splits:${wallet}`;

export const splitName = (id: string): string | undefined => read<Record<string, string>>(NAMES_KEY, {})[id];
export const savedSplits = (wallet: string) => read<string[]>(listKey(wallet), []);

export function rememberSplit(wallet: string, id: string, name?: string) {
  localStorage.setItem(listKey(wallet), JSON.stringify([id, ...savedSplits(wallet).filter((s) => s !== id)]));
  if (name) localStorage.setItem(NAMES_KEY, JSON.stringify({ ...read(NAMES_KEY, {}), [id]: name }));
}

type Filter = { type: "contract"; contractIds: string[]; topics?: string[][] };
const PAGE = 10_000; // Most ledgers the RPC scans in one call.

/** Every matching event the network still keeps, oldest first. */
async function history(filters: Filter[]): Promise<ChainEvent[]> {
  const { server } = ramal.rpc;
  const { oldestLedger, latestLedger } = await server.getHealth();
  const starts: number[] = [];
  // A margin, because the oldest ledger moves while we read.
  for (let s = oldestLedger + 50; s <= latestLedger; s += PAGE) starts.push(s);
  const pages = await Promise.all(
    starts.map((startLedger) =>
      server.getEvents({ startLedger, endLedger: Math.min(startLedger + PAGE, latestLedger + 1), filters, limit: 1000 }),
    ),
  );
  return pages.flatMap((p) => p.events.map(native));
}

export type SplitSummary = { id: string; info: RouterInfo; payments: number; received: Totals };
/** Amount per token contract. */
export type Totals = Record<string, bigint>;
/** One payment that a split shared out, rebuilt from its events. */
export type Payment = {
  key: string;
  hash: string;
  at: Date;
  split: string;
  token: string;
  total: bigint;
  fee: bigint;
  lines: { to: string; amount: bigint; waiting: boolean }[];
  /** The contract that paid, when one did. */
  from?: string;
};
export type Overview = { splits: SplitSummary[]; payments: Payment[]; received: Totals; toYou: Totals; since: Date };

const add = (into: Totals, token: string, amount: bigint) => {
  into[token] = (into[token] ?? 0n) + amount;
};

/** Payments in a list of events, newest first. */
export function paymentsFrom(events: ChainEvent[]): Payment[] {
  const open = new Map<string, Payment["lines"]>();
  const payers = new Map<string, string>();
  const done: Payment[] = [];
  for (const e of [...events].sort((x, y) => (x.id < y.id ? -1 : 1))) {
    if (!Array.isArray(e.value)) continue;
    const key = `${e.txHash}:${e.contractId}`;
    if (e.name === "router_received") {
      payers.set(key, String(e.value[0]));
      continue;
    }
    const [first, , , fee] = e.value as bigint[];
    if (e.name === "router_paid" || e.name === "router_held") {
      open.set(key, [...(open.get(key) ?? []), { to: String(e.topics[2]), amount: BigInt(first), waiting: e.name === "router_held" }]);
    }
    // Closes the distribution: the lines before it in this transaction are its shares.
    if (e.name === "router_distributed") {
      done.push({ key: e.id, hash: e.txHash, at: e.at, split: e.contractId, token: String(e.topics[1]), total: BigInt(first), fee: BigInt(fee), lines: open.get(key) ?? [], from: payers.get(key) });
      open.delete(key);
    }
  }
  return done.reverse();
}

export async function loadOverview(wallet: string): Promise<Overview> {
  const topic = (v: xdr.ScVal) => v.toXDR("base64");
  const created = await history([
    {
      type: "contract",
      contractIds: [config.contracts.routerFactory],
      topics: [[topic(xdr.ScVal.scvSymbol("router_created")), "*", topic(nativeToScVal(wallet, { type: "address" }))]],
    },
  ]);
  const ids = [...new Set([...created.map((e) => String(e.topics[1])).reverse(), ...savedSplits(wallet)])];

  const groups: string[][] = [];
  for (let i = 0; i < ids.length; i += 5) groups.push(ids.slice(i, i + 5));
  const events: ChainEvent[] = [];
  // The RPC takes five filters of five contracts per call.
  for (let i = 0; i < groups.length; i += 5) {
    events.push(...(await history(groups.slice(i, i + 5).map((contractIds) => ({ type: "contract", contractIds })))));
  }

  const infos = await Promise.all(ids.map((id) => ramal.getRouter(id).catch(() => null)));
  const splits = ids.flatMap((id, i): SplitSummary[] => {
    const info = infos[i];
    return info ? [{ id, info, payments: 0, received: {} }] : [];
  });
  const byId = new Map(splits.map((s) => [s.id, s]));

  const now = new Date();
  const since = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  const result: Overview = { splits, payments: paymentsFrom(events).filter((p) => p.at >= since), received: {}, toYou: {}, since };
  for (const p of result.payments) {
    const split = byId.get(p.split);
    if (split) {
      split.payments += 1;
      add(split.received, p.token, p.total);
    }
    add(result.received, p.token, p.total);
    for (const line of p.lines) if (line.to === wallet && !line.waiting) add(result.toYou, p.token, line.amount);
  }
  return result;
}

export const waitingIn = (p: Payment) => p.lines.reduce((n, l) => (l.waiting ? n + l.amount : n), 0n);

/** Adds up something about each payment, per token. */
export function totalsOf(payments: Payment[], pick: (p: Payment) => bigint): Totals {
  const totals: Totals = {};
  for (const p of payments) add(totals, p.token, pick(p));
  return totals;
}

export type Person = { address: string; splits: { id: string; bps: number }[]; paid: Totals; payments: number };

/** Everyone the wallet's splits pay, with what they got in the last seven days. */
export function peopleIn(data: Overview): Person[] {
  const people = new Map<string, Person>();
  const get = (address: string) => {
    const person = people.get(address) ?? { address, splits: [], paid: {}, payments: 0 };
    people.set(address, person);
    return person;
  };
  for (const s of data.splits) for (const r of s.info.recipients) get(r.address).splits.push({ id: s.id, bps: r.share_bps });
  for (const p of data.payments) {
    for (const l of p.lines) {
      const person = get(l.to);
      person.payments += 1;
      if (!l.waiting) add(person.paid, p.token, l.amount);
    }
  }
  return [...people.values()];
}
