import { formatAmount } from "@ramal/sdk";
import { Check } from "lucide-react";
import { useState } from "react";
import { config } from "../lib/ramal";
import { totalsOf, waitingIn, type Overview, type Payment } from "../lib/splits";
import { Filters, PaymentsTable, SplitGlyph, Title, labelOf, tokenOf, totalText } from "./shared";

const HOUR = 3_600_000;

export function Dashboard({ data, xlm }: { data: Overview; xlm: bigint | null }) {
  const [period, setPeriod] = useState<"day" | "week">("week");
  const { payments, splits } = data;
  const now = Date.now();
  const lastDay = payments.filter((p) => p.at.getTime() > now - 24 * HOUR);
  const dayBefore = payments.filter((p) => p.at.getTime() <= now - 24 * HOUR && p.at.getTime() > now - 48 * HOUR);
  const shown = period === "week" ? payments : lastDay;
  // One token per chart: the one paid most recently.
  const token = tokenOf(payments[0]?.token) ?? config.tokens[0];
  const chart = shown.filter((p) => p.token === token.contract);
  const received = (list: Payment[]) => totalText(totalsOf(list, (p) => p.total));
  const people = new Set(shown.flatMap((p) => p.lines.filter((l) => !l.waiting).map((l) => l.to))).size;

  return (
    <>
      <Title
        actions={
          <Filters
            label="Period"
            value={period}
            onChange={setPeriod}
            options={[
              ["day", "24 hours", lastDay.length],
              ["week", "7 days", payments.length],
            ]}
          />
        }
      >
        Home
      </Title>

      {payments.length === 0 && <Setup hasSplit={splits.length > 0} first={splits[0]?.id} />}

      <div className="overview">
        <section className="panel volume">
          <div className="volume-head">
            <div>
              <h2>Received</h2>
              <strong className="num">{received(shown)}</strong>
            </div>
            {period === "day" && (
              <div>
                <h2>Day before</h2>
                <span className="num">{received(dayBefore)}</span>
              </div>
            )}
          </div>
          <DotChart
            payments={chart}
            from={period === "week" ? data.since.getTime() : now - 24 * HOUR}
            step={period === "week" ? 3 * HOUR : HOUR / 2}
            cols={period === "week" ? 56 : 48}
            labels={period === "week" ? 7 : 6}
            unit={token.symbol}
            decimals={token.decimals}
          />
        </section>
        <div className="overview-side">
          <section className="panel">
            <h2>Your wallet</h2>
            <strong className="num">{xlm === null ? "…" : `${formatAmount(xlm, 7, 2)} XLM`}</strong>
            <p className="muted">
              <span className="num">{totalText(data.toYou)}</span> came from your splits in 7 days
            </p>
          </section>
          <section className="panel">
            <div className="panel-head">
              <h2>Top splits</h2>
              <a href="#/splits">View all</a>
            </div>
            <ul className="mini">
              {[...splits]
                .sort((a, b) => Number((b.received[token.contract] ?? 0n) - (a.received[token.contract] ?? 0n)))
                .slice(0, 3)
                .map((s) => (
                  <li key={s.id}>
                    <a href={`#/split/${s.id}`}>
                      <SplitGlyph shares={s.info.recipients.map((r) => r.share_bps)} size={20} />
                      <span className="clip">{labelOf(s.id)}</span>
                      <span className="num">{totalText(s.received)}</span>
                    </a>
                  </li>
                ))}
              {!splits.length && <li className="muted">None yet</li>}
            </ul>
          </section>
        </div>
      </div>

      <dl className="totals">
        <div>
          <dt>Payments</dt>
          <dd>{shown.length}</dd>
        </div>
        <div>
          <dt>People paid</dt>
          <dd>{people}</dd>
        </div>
        <div>
          <dt>Waiting to be collected</dt>
          <dd>{totalText(totalsOf(shown, waitingIn))}</dd>
        </div>
        <div>
          <dt>Fees</dt>
          <dd>{totalText(totalsOf(shown, (p) => p.fee), 4)}</dd>
        </div>
      </dl>

      <section>
        <div className="panel-head">
          <h2>Recent payments</h2>
          <a href="#/payments">View all</a>
        </div>
        <PaymentsTable payments={payments.slice(0, 6)} paged={false} empty="No payments in the last 7 days." />
      </section>
    </>
  );
}

/** Shown until the first payment comes in. */
function Setup({ hasSplit, first }: { hasSplit: boolean; first?: string }) {
  const steps = [
    { done: hasSplit, title: "Create a split", text: "Choose who gets paid and how much.", href: "#/create", action: "New split" },
    { done: false, title: "Make a test payment", text: "See each person receive their share.", href: first ? `#/split/${first}` : undefined, action: "Pay it" },
    { done: false, title: "Add it to your app", text: "Copy the code with your split’s address in it.", href: "#/developers", action: "See the code" },
  ];
  const next = steps.findIndex((s) => !s.done);
  return (
    <section className="panel setup">
      <h2>Get your first payment</h2>
      <ol>
        {steps.map((s, i) => (
          <li key={s.title} className={s.done ? "done" : i === next ? "next" : undefined}>
            <span className="step-n" aria-hidden>
              {s.done ? <Check size={14} /> : i + 1}
            </span>
            <div>
              <strong>{s.title}</strong>
              <span className="muted">{s.text}</span>
            </div>
            {!s.done && s.href && (
              <a className={i === next ? "btn primary" : "btn"} href={s.href}>
                {s.action}
              </a>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

const ROWS = 11;

/** Amount over time. Each column is a slice of time and fills with dots. */
function DotChart({ payments, from, step, cols, labels, unit, decimals }: { payments: Payment[]; from: number; step: number; cols: number; labels: number; unit: string; decimals: number }) {
  const columns = Array.from({ length: cols }, () => 0n);
  for (const p of payments) {
    const i = Math.min(Math.floor((p.at.getTime() - from) / step), cols - 1);
    if (i >= 0) columns[i] += p.total;
  }
  const top = columns.reduce((m, v) => (v > m ? v : m), 0n);
  const now = (Date.now() - from) / step;
  const amount = (v: bigint) => `${formatAmount(v, decimals, 2)} ${unit}`;
  const stamp = (i: number) => new Date(from + i * step);
  const long = (i: number) => stamp(i).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const tick = (i: number) => stamp(i).toLocaleString("en-US", step < HOUR ? { hour: "numeric" } : { month: "short", day: "numeric" });
  const busy = columns.flatMap((v, i) => (v > 0n ? [`${long(i)}, ${amount(v)}`] : []));
  return (
    <figure className="chart" role="img" aria-label={busy.length ? `Received over time: ${busy.join("; ")}` : "Nothing received in this period"}>
      <span className="chart-top num" aria-hidden="true">
        {top > 0n && amount(top)}
      </span>
      <svg viewBox={`0 0 ${cols * 10} ${ROWS * 10}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true">
        {columns.map((v, x) => {
          const lit = v > 0n ? Math.max(1, Math.round((Number(v) / Number(top)) * ROWS)) : 0;
          return (
            <g key={x} className={x > now ? "later" : undefined}>
              <title>{`${long(x)}: ${amount(v)}`}</title>
              <rect x={x * 10} width="10" height={ROWS * 10} />
              {Array.from({ length: ROWS }, (_, y) => (
                <circle key={y} cx={x * 10 + 5} cy={(ROWS - 1 - y) * 10 + 5} r={y < lit ? 3.6 : 1.2} className={y < lit ? "lit" : undefined} />
              ))}
            </g>
          );
        })}
      </svg>
      <div className="chart-days" style={{ gridTemplateColumns: `repeat(${labels}, 1fr)` }} aria-hidden="true">
        {Array.from({ length: labels }, (_, i) => (
          <span key={i}>{tick((i * cols) / labels)}</span>
        ))}
      </div>
    </figure>
  );
}
