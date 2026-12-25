/** 10_000 basis points = 100%. */
export const BPS = 10_000;
export const MAX_RECIPIENTS = 16;

export type Share = { address: string; percent: number };
export type Recipient = { address: string; share_bps: number };

/** "12.5" -> 125000000n (7 decimals). Throws on anything that isn't a plain number. */
export function parseAmount(text: string, decimals = 7): bigint {
  const clean = text.trim().replace(/,/g, "");
  const m = clean.match(/^(\d*)(?:\.(\d*))?$/);
  if (!m || !(m[1] || m[2])) throw new Error("Enter a valid amount");
  const [, whole, frac = ""] = m;
  if (frac.length > decimals) throw new Error(`Use at most ${decimals} decimals`);
  return BigInt(whole || "0") * 10n ** BigInt(decimals) + BigInt(frac.padEnd(decimals, "0") || "0");
}

export function formatAmount(value: bigint, decimals = 7, maxDecimals = 4): string {
  const abs = value < 0n ? -value : value;
  const base = 10n ** BigInt(decimals);
  const frac = (abs % base).toString().padStart(decimals, "0").slice(0, maxDecimals).replace(/0+$/, "");
  return `${value < 0n ? "-" : ""}${(abs / base).toLocaleString("en-US")}${frac ? `.${frac}` : ""}`;
}

export const isAddress = (a: string) => /^[GC][A-Z2-7]{55}$/.test(a);

/** Everything the contract would reject, as messages for a person. Empty = valid. */
export function checkShares(shares: Share[]): string[] {
  const problems: string[] = [];
  if (shares.length === 0) problems.push("Add at least one recipient");
  if (shares.length > MAX_RECIPIENTS) problems.push(`A router can have up to ${MAX_RECIPIENTS} recipients`);
  shares.forEach((s, i) => {
    if (!isAddress(s.address)) problems.push(`Recipient ${i + 1} needs a valid Stellar address`);
    if (!(toBps(s.percent) > 0)) problems.push(`Recipient ${i + 1} needs a share above 0%`);
  });
  const filled = shares.map((s) => s.address).filter(Boolean);
  if (new Set(filled).size !== filled.length) problems.push("The same address appears twice");
  const total = shares.reduce((sum, s) => sum + toBps(s.percent), 0);
  if (total !== BPS) problems.push(`Shares add up to ${total / 100}%. They must add up to 100%`);
  return problems;
}

export const toBps = (percent: number) => Math.round(percent * 100);

/** Same math as the contract: fee first, floor each share, remainder to the last recipient. */
export function quote(amount: bigint, shares: number[], feeBps: number): { fee: bigint; payouts: bigint[] } {
  const fee = (amount * BigInt(feeBps)) / BigInt(BPS);
  const net = amount - fee;
  let assigned = 0n;
  const payouts = shares.map((bps, i) => {
    const share = i === shares.length - 1 ? net - assigned : (net * BigInt(bps)) / BigInt(BPS);
    assigned += share;
    return share;
  });
  return { fee, payouts };
}
