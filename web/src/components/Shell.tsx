import { formatAmount, isAddress } from "@ramal/sdk";
import { ArrowLeftRight, ChevronsUpDown, CodeXml, ExternalLink, FlaskConical, House, LogOut, Plus, Search, Split, Users } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { explorer, short } from "../lib/ramal";
import { peopleIn, type Overview } from "../lib/splits";
import { nameOf, type Signer } from "../lib/wallet";
import { SplitGlyph, labelOf } from "./shared";
import { AppIcon, CopyButton } from "./ui";

const MAIN = [
  ["", "Home", House],
  ["payments", "Payments", ArrowLeftRight],
  ["splits", "Splits", Split],
  ["people", "People", Users],
] as const;
const BUILD = [
  ["developers", "Developers", CodeXml],
  ["demos", "Demos", FlaskConical],
] as const;
/** Pages that belong under a sidebar entry. */
const PARENT: Record<string, string> = { payment: "payments", split: "splits", create: "splits", person: "people" };

type Props = {
  page: string;
  param?: string;
  signer: Signer;
  xlm: bigint | null;
  overview: Overview | null;
  onLeave: () => void;
  children: ReactNode;
};

/** Frame of the app: test network strip, sidebar, search and account. */
export function Shell({ page, param, signer, xlm, overview, onLeave, children }: Props) {
  const splits = overview?.splits ?? [];
  const known = page === "split" && splits.slice(0, 5).some((s) => s.id === param);
  const link = ([key, label, Icon]: (typeof MAIN)[number] | (typeof BUILD)[number]) => (
    <a key={key} href={`#/${key}`} aria-current={!known && (PARENT[page] ?? page) === key ? "page" : undefined}>
      <Icon size={16} aria-hidden />
      {label}
    </a>
  );
  const account = <Account signer={signer} xlm={xlm} onLeave={onLeave} />;

  return (
    <div className="frame">
      <a
        className="skip"
        href="#main"
        onClick={(e) => {
          e.preventDefault();
          document.getElementById("main")?.focus();
        }}
      >
        Skip to content
      </a>
      <p className="strip">
        <strong>Test network</strong>
        <span>Payments here use play money.</span>
      </p>
      <div className="shell">
        <aside className="side">
          {account}
          <nav aria-label="Main">{MAIN.map(link)}</nav>
          {splits.length > 0 && (
            <nav aria-label="Your splits">
              <h2>Your splits</h2>
              {splits.slice(0, 5).map((s) => (
                <a key={s.id} href={`#/split/${s.id}`} aria-current={page === "split" && param === s.id ? "page" : undefined}>
                  <SplitGlyph shares={s.info.recipients.map((r) => r.share_bps)} size={16} />
                  <span className="clip">{labelOf(s.id)}</span>
                </a>
              ))}
            </nav>
          )}
          <nav aria-label="Build">
            <h2>Build</h2>
            {BUILD.map(link)}
          </nav>
          <div className="side-foot">
            <button onClick={onLeave}>
              <LogOut size={16} aria-hidden />
              Sign out
            </button>
          </div>
        </aside>
        <div className="stage">
          <header className="bar">
            <div className="bar-account">{account}</div>
            <Finder overview={overview} />
            <a className="btn primary" href="#/create">
              <Plus size={16} aria-hidden />
              New split
            </a>
          </header>
          <main id="main" className="page" tabIndex={-1}>
            {children}
          </main>
        </div>
      </div>
      <nav className="tabbar" aria-label="Main">
        {MAIN.map(link)}
      </nav>
    </div>
  );
}

function Account({ signer, xlm, onLeave }: Pick<Props, "signer" | "xlm" | "onLeave">) {
  const box = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const close = (e: Event) => {
      if (e.type === "hashchange" || (e instanceof KeyboardEvent ? e.key === "Escape" : !box.current?.contains(e.target as Node))) box.current?.removeAttribute("open");
    };
    const events = ["hashchange", "pointerdown", "keydown"];
    events.forEach((n) => addEventListener(n, close));
    return () => events.forEach((n) => removeEventListener(n, close));
  }, []);
  const kind = signer.kind === "demo" ? "Test wallet" : "Varial";
  return (
    <details className="account" ref={box}>
      <summary aria-label={`Account: ${kind}, ${signer.address}`}>
        <AppIcon />
        <span className="account-id">
          <strong>{kind}</strong>
          <span className="mono muted">{short(signer.address, 5)}</span>
        </span>
        <ChevronsUpDown size={14} aria-hidden />
      </summary>
      <div className="menu">
        <div className="menu-head">
          <span className="muted">Balance</span>
          <strong className="num">{xlm === null ? "…" : `${formatAmount(xlm, 7, 2)} XLM`}</strong>
          <span className="mono">
            {short(signer.address, 8)} <CopyButton text={signer.address} what="your address" />
          </span>
        </div>
        <a href={explorer.address(signer.address)} target="_blank" rel="noreferrer">
          <ExternalLink size={16} aria-hidden /> Stellar explorer
        </a>
        <span className="menu-mobile">
          {BUILD.map(([key, label, Icon]) => (
            <a key={key} href={`#/${key}`}>
              <Icon size={16} aria-hidden /> {label}
            </a>
          ))}
        </span>
        <button onClick={onLeave}>
          <LogOut size={16} aria-hidden /> Sign out
        </button>
      </div>
    </details>
  );
}

/** Finds splits, people and any address. "/" focuses it. */
function Finder({ overview }: { overview: Overview | null }) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "/" || (e.target as HTMLElement).closest("input, select, textarea")) return;
      e.preventDefault();
      input.current?.focus();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, []);

  const q = query.trim().toLowerCase();
  const hits: { href: string; label: string; kind: string }[] = [];
  if (q && overview) {
    const match = (label: string, id: string) => label.toLowerCase().includes(q) || id.toLowerCase().includes(q);
    for (const s of overview.splits) if (match(labelOf(s.id), s.id)) hits.push({ href: `#/split/${s.id}`, label: labelOf(s.id), kind: "Split" });
    for (const p of peopleIn(overview)) {
      const label = nameOf(p.address) ?? short(p.address, 6);
      if (match(label, p.address)) hits.push({ href: `#/person/${p.address}`, label, kind: "Person" });
    }
    for (const p of overview.payments) if (p.hash === q) hits.push({ href: `#/payment/${p.key}`, label: short(p.hash, 6), kind: "Payment" });
  }
  const address = query.trim();
  if (!hits.length && isAddress(address) && address.startsWith("C")) hits.push({ href: `#/split/${address}`, label: `Look up ${short(address, 6)}`, kind: "Split" });

  return (
    <form
      className="search"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        if (!hits[0]) return;
        location.hash = hits[0].href;
        setQuery("");
        input.current?.blur();
      }}
      onKeyDown={(e) => e.key === "Escape" && setQuery("")}
    >
      <Search size={15} aria-hidden />
      <input ref={input} name="search" autoComplete="off" spellCheck={false} aria-label="Search splits, people and addresses" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} />
      <kbd aria-hidden>/</kbd>
      {q && (
        <ul className="menu search-hits">
          {hits.slice(0, 7).map((h) => (
            <li key={h.href}>
              <a href={h.href} onClick={() => setQuery("")}>
                <span className="clip">{h.label}</span>
                <span className="muted">{h.kind}</span>
              </a>
            </li>
          ))}
          {!hits.length && <li className="muted">Nothing found. You can paste a full split address.</li>}
        </ul>
      )}
    </form>
  );
}
