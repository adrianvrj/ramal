// Pieces that several pages of the app use.
import { formatAmount } from "@ramal/sdk";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState, type ReactNode } from "react";
import { config, explorer, short } from "../lib/ramal";
import { colorOf } from "../lib/palette";
import { splitName, waitingIn, type Payment, type Totals } from "../lib/splits";
import { nameOf } from "../lib/wallet";

export const tokenOf = (contract: string) => config.tokens.find((t) => t.contract === contract);
export const totalText = (totals: Totals, digits = 2) => {
  const list = config.tokens.filter((t) => totals[t.contract]).map((t) => `${formatAmount(totals[t.contract], t.decimals, digits)} ${t.symbol}`);
  return list.length ? list.join(" + ") : `0 ${config.tokens[0].symbol}`;
};
export const money = (amount: bigint, contract: string) => {
  const t = tokenOf(contract);
  return `${formatAmount(amount, t?.decimals ?? 7)} ${t?.symbol ?? ""}`;
};
export const labelOf = (id: string) => splitName(id) ?? (id === config.contracts.storefrontRouter ? "Example shop" : short(id, 5));
export const personOf = (address: string) => nameOf(address) ?? short(address, 5);
const when = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
export const Time = ({ at }: { at: Date }) => <time dateTime={at.toISOString()}>{when.format(at)}</time>;

/** A split at icon size: a tile divided by share. */
export function SplitGlyph({ shares, size = 28 }: { shares: number[]; size?: number }) {
  let y = 0;
  return (
    <svg className="glyph" width={size} height={size} viewBox="0 0 10000 10000" preserveAspectRatio="none" aria-hidden="true">
      {shares.map((s, i) => {
        const rect = <rect key={i} y={y} width="10000" height={s} fill={colorOf(i)} />;
        y += s;
        return rect;
      })}
    </svg>
  );
}

export const Status = ({ payment }: { payment: Payment }) =>
  waitingIn(payment) > 0n ? <span className="status waiting">Part waiting</span> : <span className="status ok">Paid out</span>;

export function Title({ children, back, actions }: { children: ReactNode; back?: [href: string, label: string]; actions?: ReactNode }) {
  return (
    <div className="title">
      {back && (
        <a className="back" href={back[0]}>
          {back[1]}
        </a>
      )}
      <div className="title-row">
        <h1>{children}</h1>
        {actions && <div className="actions">{actions}</div>}
      </div>
    </div>
  );
}

/** Buttons that filter the table under them. */
export function Filters<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string, number])[]; onChange: (v: T) => void }) {
  return (
    <div className="filters" role="group" aria-label={label}>
      {options.map(([key, text, count]) => (
        <button key={key} aria-pressed={value === key} onClick={() => onChange(key)}>
          {text} <span className="num">{count}</span>
        </button>
      ))}
    </div>
  );
}

const PAGE = 20;
/** Table body with pages of twenty and a count, plus a line for when it is empty. */
export function Table<T>({ items, head, row, empty, unit, paged = true }: { items: T[]; head: ReactNode; row: (item: T) => ReactNode; empty: ReactNode; unit: string; paged?: boolean }) {
  const [at, setAt] = useState(0);
  const start = Math.min(at, Math.max(0, Math.ceil(items.length / PAGE) - 1)) * PAGE;
  const end = Math.min(start + PAGE, items.length);
  return (
    <>
      <table className="table">
        <thead>
          <tr>{head}</tr>
        </thead>
        <tbody>{items.slice(start, end).map(row)}</tbody>
      </table>
      {!items.length && <div className="table-empty">{empty}</div>}
      {paged && items.length > 0 && (
        <div className="pager">
          {items.length > PAGE && (
            <>
              <button className="icon-btn" aria-label="Previous page" disabled={start === 0} onClick={() => setAt(start / PAGE - 1)}>
                <ChevronLeft size={16} aria-hidden />
              </button>
              <button className="icon-btn" aria-label="Next page" disabled={end === items.length} onClick={() => setAt(start / PAGE + 1)}>
                <ChevronRight size={16} aria-hidden />
              </button>
            </>
          )}
          <span className="num">
            {items.length > PAGE && `${start + 1}–${end} of `}
            {items.length} {items.length === 1 ? unit : unit === "person" ? "people" : `${unit}s`}
          </span>
        </div>
      )}
    </>
  );
}

/** Makes a whole row open its page. The link inside keeps it reachable by keyboard. */
export const rowLink = (href: string) => ({
  className: "row",
  onClick: (e: React.MouseEvent) => {
    if (!(e.target as HTMLElement).closest("a, button")) location.hash = href;
  },
});

export function PaymentsTable({ payments, showSplit = true, paged = true, external = false, empty }: { payments: Payment[]; showSplit?: boolean; /** Rows open the explorer: for splits that aren’t yours. */ external?: boolean; paged?: boolean; empty: ReactNode }) {
  return (
    <Table
      items={payments}
      unit="payment"
      paged={paged}
      empty={empty}
      head={
        <>
          <th>Amount</th>
          <th>Status</th>
          {showSplit && <th className="wide-only">Split</th>}
          <th className="wide-only">Paid to</th>
          <th className="right">Date</th>
        </>
      }
      row={(p) => (
        <tr key={p.key} {...(external ? {} : rowLink(`#/payment/${p.key}`))}>
          <td>
            <a className="strong num" {...(external ? { href: explorer.tx(p.hash), target: "_blank", rel: "noreferrer" } : { href: `#/payment/${p.key}` })}>
              {money(p.total, p.token)}
            </a>
            {showSplit && <span className="phone-only muted">{labelOf(p.split)}</span>}
          </td>
          <td>
            <Status payment={p} />
          </td>
          {showSplit && <td className="wide-only">{labelOf(p.split)}</td>}
          <td className="wide-only muted">
            {p.lines.slice(0, 3).map((l) => personOf(l.to)).join(", ")}
            {p.lines.length > 3 && ` and ${p.lines.length - 3} more`}
          </td>
          <td className="right muted">
            <Time at={p.at} />
          </td>
        </tr>
      )}
    />
  );
}
