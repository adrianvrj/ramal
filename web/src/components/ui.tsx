import { Check, Copy, ExternalLink } from "lucide-react";
import { useState, type ReactNode } from "react";
import { explorer, short } from "../lib/ramal";
import { nameOf } from "../lib/wallet";

/** An r built like a branch line: two tracks come in together and one leaves. */
export function Mark({ size = 22 }: { size?: number }) {
  return (
    <svg className="mark" width={(size * 24) / 26} height={size} viewBox="0 0 24 26" aria-hidden="true">
      <path className="mark-stem" d="M0 0h8v26H0z" />
      <path className="mark-branch" d="M8 26V16A16 16 0 0 1 24 0v8a8 8 0 0 0-8 8v10z" />
    </svg>
  );
}

/** The app icon: the same r on a tile. */
export const AppIcon = ({ size = 28 }: { size?: number }) => <img src="/favicon.svg" width={size} height={size} alt="" />;

export function CopyButton({ text, what = "address" }: { text: string; what?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="icon-btn"
      aria-label={copied ? "Copied" : `Copy ${what}`}
      title={copied ? "Copied" : `Copy ${what}`}
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1200);
      }}
    >
      {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
    </button>
  );
}

export function Addr({ value, link = true, chars = 5, copy = true }: { value: string; link?: boolean; chars?: number; copy?: boolean }) {
  const name = nameOf(value);
  return (
    <span className="addr">
      {name && <span className="addr-name">{name}</span>}
      {link ? (
        <a href={explorer.address(value)} target="_blank" rel="noreferrer" className="mono" title={value}>
          {short(value, chars)}
        </a>
      ) : (
        <span className="mono" title={value}>
          {short(value, chars)}
        </span>
      )}
      {copy && <CopyButton text={value} />}
    </span>
  );
}

export function TxLink({ hash, label = "View transaction" }: { hash: string; label?: string }) {
  return (
    <a className="txlink" href={explorer.tx(hash)} target="_blank" rel="noreferrer">
      {label}
      <ExternalLink size={14} aria-hidden />
    </a>
  );
}

export function PageHead({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-head">
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </div>
  );
}

export function Notice({ kind = "info", children }: { kind?: "info" | "warn" | "error"; children: ReactNode }) {
  return (
    <div className={`notice ${kind}`} role={kind === "error" ? "alert" : undefined}>
      {children}
    </div>
  );
}

export function Spinner() {
  return <span className="spinner" role="status" aria-label="Working" />;
}

/** Runs an async action with busy/error state. */
export function useAction() {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async <T,>(label: string, fn: () => Promise<T>): Promise<T | undefined> => {
    setBusy(label);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return undefined;
    } finally {
      setBusy(null);
    }
  };
  return { busy, error, run };
}
