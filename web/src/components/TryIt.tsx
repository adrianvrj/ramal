import { formatAmount, parseAmount, quote, type RouterInfo } from "@ramal/sdk";
import { Check } from "lucide-react";
import { useEffect, useState } from "react";
import { splitName } from "../lib/splits";
import { escrow, storefront } from "../lib/integrations";
import { config, eventsFor, pct, short, ramal, type ChainEvent } from "../lib/ramal";
import type { Signer } from "../lib/wallet";
import { EventList } from "./EventList";
import { Addr, Notice, PageHead, Spinner, TxLink, useAction } from "./ui";

const XLM = config.tokens[0];
const PLATFORM_FEE_BPS = 100;
const TRUSTLESS_FEE_BPS = 30;

const STEPS = [
  { key: "deploy", title: "Create the escrow", detail: "The split’s address is set as the receiver" },
  { key: "fund", title: "The client pays in", detail: "" },
  { key: "complete", title: "The team marks the work done", detail: "" },
  { key: "approve", title: "The client approves it", detail: "" },
  { key: "release", title: "The money is released", detail: "Everyone is paid in this same transaction" },
] as const;
type StepKey = (typeof STEPS)[number]["key"];

export function TryIt({ signer, routers, go }: { signer: Signer | null; routers: string[]; go: (path: string) => void }) {
  return (
    <>
      <PageHead title="See it at work">
        Two example apps that take a payment and leave the sharing to Ramal. Everything runs on the test network.
      </PageHead>
      <Shop signer={signer} />
      <Escrow signer={signer} routers={routers} go={go} />
    </>
  );
}

function Shop({ signer }: { signer: Signer | null }) {
  const [sale, setSale] = useState<{ hash: string; events: ChainEvent[] } | null>(null);
  const { busy, error, run } = useAction();
  const { storefrontRouter } = config.contracts;
  const buy = () =>
    run("buy", async () => {
      const { hash, ledger } = await storefront.buy(signer!);
      const events = (await eventsFor([storefrontRouter], ledger)).filter((e) => e.txHash === hash);
      setSale({ hash, events });
    });
  return (
    <section className="block demo">
      <div>
        <h2>A shop</h2>
        <p>
          You buy something for 10 XLM. The seller gets 90% and the marketplace 10%, through <a href={`#/split/${storefrontRouter}`}>this split</a>.
        </p>
      </div>
      <div>
      <div className="actions">
        <button className="btn primary" disabled={!!busy} onClick={signer ? buy : () => { location.hash = "/signin"; }}>
          {busy && <Spinner />} {signer ? "Buy for 10 XLM" : "Sign in to buy"}
        </button>
        {sale && <TxLink hash={sale.hash} />}
      </div>
      {error && <Notice kind="error">{error}</Notice>}
      {sale && <EventList events={sale.events} links={false} />}
      </div>
    </section>
  );
}

function Escrow({ signer, routers, go }: { signer: Signer | null; routers: string[]; go: (path: string) => void }) {
  const [router, setRouter] = useState(routers[0] ?? config.contracts.storefrontRouter);
  const [amount, setAmount] = useState("100");
  const [info, setInfo] = useState<RouterInfo | null>(null);
  const [escrowId, setEscrowId] = useState<string | null>(null);
  const [done, setDone] = useState<Partial<Record<StepKey, string>>>({});
  const [events, setEvents] = useState<ChainEvent[]>([]);
  const { busy, error, run } = useAction();

  useEffect(() => {
    setInfo(null);
    ramal.getRouter(router).then(setInfo, () => setInfo(null));
  }, [router]);

  let units = 0n;
  try {
    units = parseAmount(amount);
  } catch {
    // Shown as a disabled button and empty preview while typing.
  }
  const cut = (bps: number) => (units * BigInt(bps)) / 10_000n;
  const received = units - cut(TRUSTLESS_FEE_BPS) - cut(PLATFORM_FEE_BPS);
  const split = info && quote(received, info.recipients.map((r) => r.share_bps), info.fee.bps);
  const next = STEPS.find((s) => !done[s.key])?.key;

  const doStep = async (key: StepKey, id: string | null): Promise<string> => {
    const s = signer!;
    const mark = (hash: string) => setDone((d) => ({ ...d, [key]: hash }));
    if (key === "deploy") {
      const res = await escrow.deploy(s, {
        amount: units,
        platformFeeBps: PLATFORM_FEE_BPS,
        token: XLM.contract,
        receiver: router,
        owner: s.address,
      });
      setEscrowId(res.escrowId);
      mark(res.hash);
      return res.escrowId;
    }
    const res = key === "fund" ? await escrow.fund(s, id!, units) : await escrow[key](s, id!);
    mark(res.hash);
    if (key === "release") {
      setEvents((await eventsFor([id!, router], res.ledger)).filter((e) => e.txHash === res.hash));
    }
    return id!;
  };

  const runRest = () =>
    run("all", async () => {
      let id = escrowId;
      for (const s of STEPS) if (!done[s.key]) id = await doStep(s.key, id);
    });

  const reset = () => {
    setEscrowId(null);
    setDone({});
    setEvents([]);
  };

  return (
    <section className="block demo">
        <div>
          <h2>An escrow</h2>
          <p>A client puts the money aside, the team delivers, and approving the work pays the whole team. You play every part here.</p>
          <label className="field">
            Pay the team with
            <select className="mono" value={router} disabled={!!escrowId} onChange={(e) => setRouter(e.target.value)}>
              {[...routers, config.contracts.storefrontRouter]
                .filter((r, i, all) => all.indexOf(r) === i)
                .map((r) => (
                  <option key={r} value={r}>
                    {splitName(r) ?? (r === config.contracts.storefrontRouter ? `Example shop, ${short(r, 6)}` : short(r, 10))}
                  </option>
                ))}
            </select>
          </label>
          {routers.length === 0 && (
            <button className="btn" onClick={() => go("create")}>
              Create your own split
            </button>
          )}
          <label className="field">
            Amount in XLM
            <input value={amount} disabled={!!escrowId} inputMode="decimal" onChange={(e) => setAmount(e.target.value)} />
          </label>
          {split && units > 0n && (
            <ul className="receipt">
              {info.recipients.map((r, i) => (
                <li key={r.address}>
                  <Addr value={r.address} copy={false} />
                  <span className="muted grow num">{pct(r.share_bps)}</span>
                  <span className="num">{formatAmount(split.payouts[i])}</span>
                </li>
              ))}
              <li>
                Ramal, {pct(info.fee.bps)}<span className="num">{formatAmount(split.fee)}</span>
              </li>
              <li>
                Trustless Work, {pct(TRUSTLESS_FEE_BPS)}<span className="num">{formatAmount(cut(TRUSTLESS_FEE_BPS))}</span>
              </li>
              <li>
                Platform, {pct(PLATFORM_FEE_BPS)}<span className="num">{formatAmount(cut(PLATFORM_FEE_BPS))}</span>
              </li>
            </ul>
          )}
        </div>
        <div>
          <ol className="steps">
            {STEPS.map((s, i) => (
              <li key={s.key} className={done[s.key] ? "done" : next === s.key ? "next" : undefined}>
                <span className="step-n" aria-hidden>
                  {done[s.key] ? <Check size={15} /> : i + 1}
                </span>
                <div>
                  <strong>{s.title}</strong>
                  {s.detail && <span className="muted small">{s.detail}</span>}
                </div>
                {done[s.key] ? <TxLink hash={done[s.key]!} label="View" /> : busy && next === s.key ? <Spinner /> : null}
              </li>
            ))}
          </ol>
          <div className="actions">
            {next ? (
              <>
                <button className="btn primary" disabled={!!busy || units <= 0n || !info} onClick={signer ? runRest : () => go("signin")}>
                  {signer ? (escrowId ? "Finish the rest" : "Run all five steps") : "Sign in to run it"}
                </button>
                <button className="btn" disabled={!signer || !!busy || units <= 0n || !info} onClick={() => run(next, () => doStep(next, escrowId))}>
                  Do only the next step
                </button>
              </>
            ) : (
              <button className="btn" onClick={reset}>
                Start again
              </button>
            )}
          </div>
          {error && <Notice kind="error">{error}</Notice>}
          {events.length > 0 && (
            <>
              <h3>Who got what</h3>
              <EventList events={events} links={false} />
            </>
          )}
        </div>
    </section>
  );
}
