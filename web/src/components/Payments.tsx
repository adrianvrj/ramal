import { Download } from "lucide-react";
import { useState } from "react";
import { formatAmount } from "@ramal/sdk";
import { explorer, short } from "../lib/ramal";
import { totalsOf, waitingIn, type Overview, type Payment } from "../lib/splits";
import { Filters, PaymentsTable, Status, Time, Title, labelOf, money, personOf, tokenOf, totalText } from "./shared";
import { CopyButton, TxLink } from "./ui";

function downloadCsv(payments: Payment[]) {
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v);
  const rows = payments.flatMap((p) => {
    const t = tokenOf(p.token);
    const amount = (v: bigint) => formatAmount(v, t?.decimals ?? 7).replaceAll(",", "");
    return p.lines.map((l) => [p.at.toISOString(), p.split, labelOf(p.split), l.to, personOf(l.to), amount(l.amount), t?.symbol ?? p.token, l.waiting ? "waiting" : "paid", p.hash]);
  });
  const csv = [["date", "split", "split_name", "recipient", "recipient_name", "amount", "token", "status", "transaction"], ...rows].map((r) => r.map(cell).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  Object.assign(document.createElement("a"), { href: url, download: "ramal-payments.csv" }).click();
  URL.revokeObjectURL(url);
}

export function PaymentsPage({ data }: { data: Overview }) {
  const [status, setStatus] = useState<"all" | "paid" | "waiting">("all");
  const [split, setSplit] = useState("");
  const ofSplit = data.payments.filter((p) => !split || p.split === split);
  const waiting = ofSplit.filter((p) => waitingIn(p) > 0n);
  const paid = ofSplit.filter((p) => waitingIn(p) === 0n);
  const shown = { all: ofSplit, paid, waiting }[status];
  // Every digit, so the totals add up.
  const sum = (pick: (p: Payment) => bigint) => totalText(totalsOf(shown, pick), 7);
  return (
    <>
      <Title
        actions={
          <button className="btn" disabled={!shown.length} onClick={() => downloadCsv(shown)}>
            <Download size={15} aria-hidden /> Export
          </button>
        }
      >
        Payments
      </Title>
      <div className="toolbar">
        <Filters
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            ["all", "All", ofSplit.length],
            ["paid", "Paid out", paid.length],
            ["waiting", "Part waiting", waiting.length],
          ]}
        />
        <select aria-label="Split" value={split} onChange={(e) => setSplit(e.target.value)}>
          <option value="">All splits</option>
          {data.splits.map((s) => (
            <option key={s.id} value={s.id}>
              {labelOf(s.id)}
            </option>
          ))}
        </select>
      </div>
      <dl className="totals">
        <div>
          <dt>Received</dt>
          <dd>{sum((p) => p.total)}</dd>
        </div>
        <div>
          <dt>Paid out</dt>
          <dd>{sum((p) => p.total - p.fee - waitingIn(p))}</dd>
        </div>
        <div>
          <dt>Waiting</dt>
          <dd>{sum(waitingIn)}</dd>
        </div>
        <div>
          <dt>Fees</dt>
          <dd>{sum((p) => p.fee)}</dd>
        </div>
      </dl>
      <PaymentsTable payments={shown} empty={status === "all" ? "No payments in the last 7 days." : "No payments with this status in the last 7 days."} />
      <p className="note">Shows the last 7 days. Older payments stay on the public Stellar explorer.</p>
    </>
  );
}

export function PaymentPage({ data, id }: { data: Overview; id?: string }) {
  const p = data.payments.find((x) => x.key === id);
  if (!p) {
    return (
      <>
        <Title back={["#/payments", "Payments"]}>Payment not found</Title>
        <p>It may be older than 7 days, or belong to a split this wallet didn’t create.</p>
      </>
    );
  }
  return (
    <>
      <Title back={["#/payments", "Payments"]} actions={<TxLink hash={p.hash} label="View on explorer" />}>
        <span className="num">{money(p.total, p.token)}</span> <Status payment={p} />
      </Title>
      <div className="record">
        <div>
          <section>
            <h2>Breakdown</h2>
            <ul className="lines">
              <li>
                <span>Payment received</span>
                <span className="num">{money(p.total, p.token)}</span>
              </li>
              <li>
                <span>
                  Ramal’s fee <span className="fee-tick" aria-hidden />
                </span>
                <span className="num">−{money(p.fee, p.token)}</span>
              </li>
              <li className="sum">
                <span>Shared between {p.lines.length}</span>
                <span className="num">{money(p.total - p.fee, p.token)}</span>
              </li>
            </ul>
          </section>
          <section>
            <h2>Who got paid</h2>
            <ul className="lines">
              {p.lines.map((l) => (
                <li key={l.to}>
                  <a href={`#/person/${l.to}`}>{personOf(l.to)}</a>
                  {l.waiting && <span className="status waiting">Waiting to be collected</span>}
                  <span className="num">{money(l.amount, p.token)}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <dl className="details">
          <h2>Details</h2>
          <div>
            <dt>Date</dt>
            <dd>
              <Time at={p.at} />
            </dd>
          </div>
          <div>
            <dt>Split</dt>
            <dd>
              <a href={`#/split/${p.split}`}>{labelOf(p.split)}</a>
            </dd>
          </div>
          {p.from && (
            <div>
              <dt>Paid by contract</dt>
              <dd>
                <a className="mono" href={explorer.address(p.from)} target="_blank" rel="noreferrer">
                  {short(p.from, 6)}
                </a>
              </dd>
            </div>
          )}
          <div>
            <dt>Transaction</dt>
            <dd className="mono">
              {short(p.hash, 8)} <CopyButton text={p.hash} what="transaction hash" />
            </dd>
          </div>
        </dl>
      </div>
    </>
  );
}
