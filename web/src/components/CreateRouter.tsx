import { MAX_RECIPIENTS, checkShares, formatAmount, isAddress, quote, toBps } from "@ramal/sdk";
import { Plus, X } from "lucide-react";
import { useState } from "react";
import { config, feePercent, pct, ramal } from "../lib/ramal";
import { friendbot, getBook, newBookEntry, type Signer } from "../lib/wallet";
import { FlowRows } from "./Flow";
import { Addr, CopyButton, Notice, PageHead, Spinner, TxLink, useAction } from "./ui";

type Row = { address: string; percent: string };
const HUNDRED = 100_0000000n;

export function CreateRouter({
  signer,
  initial,
  onCreated,
  go,
}: {
  signer: Signer;
  initial: number[];
  onCreated: (id: string, name: string) => void;
  go: (path: string) => void;
}) {
  const [rows, setRows] = useState<Row[]>(() => initial.map((p) => ({ address: "", percent: String(p) })));
  const [name, setName] = useState("");
  const [editable, setEditable] = useState(false);
  const [created, setCreated] = useState<{ router: string; hash: string } | null>(null);
  const { busy, error, run } = useAction();

  const shares = rows.map((r) => ({ address: r.address, percent: Number(r.percent) || 0 }));
  const bps = shares.map((s) => toBps(s.percent));
  const total = bps.reduce((a, b) => a + b, 0);
  const problems = checkShares(shares);
  const { fee, payouts } = quote(HUNDRED, bps, config.fee.bps);

  const set = (i: number, patch: Partial<Row>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const fillTestWallets = () => {
    const used = new Set(rows.map((r) => r.address));
    const free = getBook().filter((b) => !used.has(b.address));
    const fresh = () => {
      const { address } = newBookEntry();
      // Best effort: an unfunded wallet still works, its small XLM shares are just held.
      friendbot(address).catch(() => undefined);
      return address;
    };
    setRows(rows.map((r) => (r.address ? r : { ...r, address: free.shift()?.address ?? fresh() })));
  };

  const create = () =>
    run("create", async () => {
      const res = await ramal.createRouter(signer, shares, editable ? { controller: signer.address } : {});
      setCreated(res);
      onCreated(res.router, name.trim());
    });

  if (created) {
    return (
      <>
        <PageHead title={name.trim() ? `${name.trim()} is ready` : "Your split is ready"}>
          This is its address. Payments from your app or contract are shared out the moment they arrive. Money sent straight
          from a wallet waits here until someone releases it.
        </PageHead>
        <div className="created">
          <p className="big-address mono">
            {created.router}
            <CopyButton text={created.router} />
          </p>
          <FlowRows shares={bps} className="compact">
            {shares.map((s, i) => (
              <li key={s.address}>
                <Addr value={s.address} />
                <strong className="num">{pct(bps[i])}</strong>
              </li>
            ))}
          </FlowRows>
          <div className="actions">
            <button className="btn primary" onClick={() => go(`split/${created.router}`)}>
              Open split
            </button>
            <button className="btn" onClick={() => go("demos")}>
              See it in an escrow
            </button>
            <button className="btn" onClick={() => setCreated(null)}>
              Create another
            </button>
            <TxLink hash={created.hash} />
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHead title="New split">Who should get paid, and how much of each payment?</PageHead>
      <div className="with-aside">
        <div>
          <label className="field split-title">
            Name
            <input name="split-name" autoComplete="off" maxLength={40} placeholder="Online store" value={name} onChange={(e) => setName(e.target.value)} />
            <span className="muted small">Only you see it, in this browser.</span>
          </label>
          <FlowRows shares={bps} className="edit">
            {rows.map((r, i) => (
              <li key={i}>
                <input
                  className="mono"
                  name={`recipient-${i}`}
                  autoComplete="off"
                  spellCheck={false}
                  aria-label={`Address of person ${i + 1}`}
                  aria-invalid={!!r.address && !isAddress(r.address)}
                  placeholder="Stellar address, G… or C…"
                  value={r.address}
                  onChange={(e) => set(i, { address: e.target.value.trim() })}
                  list="book"
                />
                <span className="pct-input">
                  <input
                    name={`share-${i}`}
                    autoComplete="off"
                    aria-label={`Share of person ${i + 1}, in percent`}
                    inputMode="decimal"
                    value={r.percent}
                    onChange={(e) => set(i, { percent: e.target.value })}
                  />
                  %
                </span>
                <button className="icon-btn" aria-label={`Remove person ${i + 1}`} disabled={rows.length === 1} onClick={() => setRows(rows.filter((_, j) => j !== i))}>
                  <X size={17} aria-hidden />
                </button>
              </li>
            ))}
          </FlowRows>
          <datalist id="book">
            {getBook().map((b) => (
              <option key={b.address} value={b.address}>
                {b.name}
              </option>
            ))}
          </datalist>
          <div className="actions under-flow">
            <button className="btn" disabled={rows.length >= MAX_RECIPIENTS} onClick={() => setRows([...rows, { address: "", percent: "" }])}>
              <Plus size={16} aria-hidden /> Add person
            </button>
            <button className="btn" onClick={fillTestWallets}>
              Use test people
            </button>
          </div>

          <fieldset className="mode">
            <legend>Can the shares change later?</legend>
            <label>
              <input type="radio" name="mode" checked={!editable} onChange={() => setEditable(false)} />
              <span>
                <strong>No, lock them</strong>
                Nobody can edit them, you included. Everyone on the list can count on their share.
              </span>
            </label>
            <label>
              <input type="radio" name="mode" checked={editable} onChange={() => setEditable(true)} />
              <span>
                <strong>Yes, I can edit them</strong>
                Useful while a team is still settling. You can lock them later.
              </span>
            </label>
          </fieldset>
        </div>

        <aside className="summary">
          <h2>When 100 comes in</h2>
          <ul className="receipt">
            {rows.map((r, i) => (
              <li key={i}>
                {isAddress(r.address) ? <Addr value={r.address} link={false} copy={false} /> : <span className="muted">Person {i + 1}</span>}
                <span className="num">{total === 10_000 ? formatAmount(payouts[i]) : "–"}</span>
              </li>
            ))}
            <li>
              <span>Ramal fee, {feePercent}%</span>
              <span className="num">{formatAmount(fee)}</span>
            </li>
            <li className={total === 10_000 ? "sum" : "sum off"}>
              <span>Total shared</span>
              <span className="num">{pct(total)}</span>
            </li>
          </ul>
          {rows.some((r) => r.address) && problems.length > 0 && (
            <Notice kind="warn">
              {problems.slice(0, 3).map((p) => (
                <div key={p}>{p}</div>
              ))}
            </Notice>
          )}
          {error && <Notice kind="error">{error}</Notice>}
          <button className="btn primary wide" disabled={problems.length > 0 || !!busy} onClick={create}>
            {busy && <Spinner />} Create split
          </button>
        </aside>
      </div>
    </>
  );
}
