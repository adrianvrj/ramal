import { formatAmount, isAddress, parseAmount, type RouterInfo, type Token } from "@ramal/sdk";
import { BadgeCheck, CircleHelp, Lock, LockOpen, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { addTrustline, balanceOrZero, config, eventsFor, pct, ramal, type ChainEvent } from "../lib/ramal";
import { paymentsFrom, splitName, type Payment } from "../lib/splits";
import { accountExists, bookSigner, friendbot, getBook, hasTrustline, type Signer } from "../lib/wallet";
import { FlowRows } from "./Flow";
import { PaymentsTable, Title } from "./shared";
import { Addr, CopyButton, Notice, PageHead, Spinner, TxLink, useAction } from "./ui";

type Holding = { balance: bigint; pending: bigint; trust: boolean };
type Snapshot = { info: RouterInfo; holdings: Record<string, Holding>; distributable: bigint; events: ChainEvent[] };

const canHold = async (address: string, token: Token) =>
  address.startsWith("C") || (token.native ? accountExists(address) : hasTrustline(address, token.symbol, token.issuer!));

async function load(router: string, token: Token): Promise<Snapshot> {
  const info = await ramal.getRouter(router);
  const [distributable, events, holdings] = await Promise.all([
    ramal.distributable(router, token.contract),
    eventsFor([router]),
    Promise.all(
      info.recipients.map(async ({ address }) => {
        const [balance, pending, trust] = await Promise.all([
          balanceOrZero(token.contract, address),
          ramal.pending(router, token.contract, address),
          canHold(address, token),
        ]);
        return [address, { balance, pending, trust }] as const;
      }),
    ),
  ]);
  return { info, holdings: Object.fromEntries(holdings), distributable, events: events.reverse() };
}

export function RouterView({
  signer,
  id,
  week,
  onChange,
  go,
}: {
  signer: Signer | null;
  id: string | null;
  week?: Payment[];
  onChange: () => void;
  go: (path: string) => void;
}) {
  const [input, setInput] = useState("");
  const open = (e: React.FormEvent) => {
    e.preventDefault();
    go(`split/${input}`);
    setInput("");
  };
  return (
    <>
      {id ? (
        <Router key={id} id={id} signer={signer} week={week} onChange={onChange} />
      ) : (
        <PageHead title="Look up a split">Got an address from someone? See who it pays and what it charges before you send money.</PageHead>
      )}
      {!id && (
        <>
          <form className="lookup" onSubmit={open}>
            <input className="mono" name="router" autoComplete="off" spellCheck={false} aria-label="Split address" placeholder="Split address, C…" value={input} onChange={(e) => setInput(e.target.value.trim())} />
            <button className="btn primary" disabled={!isAddress(input) || !input.startsWith("C")}>
              Look up
            </button>
          </form>
          <p className="muted">
            No address at hand? Open the <a href={`#/split/${config.contracts.storefrontRouter}`}>split our example shop uses</a>.
          </p>
        </>
      )}
    </>
  );
}

function Router({ id, signer, week, onChange }: { id: string; signer: Signer | null; week?: Payment[]; onChange: () => void }) {
  const [token, setToken] = useState<Token>(config.tokens[0]);
  const [data, setData] = useState<Snapshot | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [amount, setAmount] = useState("10");
  const [done, setDone] = useState<{ text: string; hash: string } | null>(null);
  const { busy, error, run } = useAction();

  const refresh = useCallback(async () => {
    try {
      setData(await load(id, token));
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
    }
  }, [id, token]);

  useEffect(() => {
    ramal.isVerified(id).then(setVerified, () => setVerified(null));
  }, [id]);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 10_000);
    return () => clearInterval(t);
  }, [refresh]);

  if (!data) {
    return (
      <>
        <PageHead title="Split" />
        {loadError ? <Notice kind="error">Couldn’t open this split. {loadError}.</Notice> : <p className="muted"><Spinner /> Reading it from the network…</p>}
      </>
    );
  }

  const act = (label: string, text: string, fn: () => Promise<{ hash: string }>) =>
    run(label, async () => {
      setDone(null);
      setDone({ text, hash: (await fn()).hash });
      await refresh();
      onChange();
    });

  const { info, holdings, distributable, events } = data;
  // The week comes from the account and refreshes slowly, so add what just happened.
  const seen = new Map([...(week ?? []), ...paymentsFrom(events)].map((p) => [p.key, p]));
  const payments = [...seen.values()].sort((a, b) => b.at.getTime() - a.at.getTime());
  const isMine = !!info.controller && signer?.address === info.controller;

  return (
    <>
      <div className="page-head">
        <Title back={signer ? ["#/splits", "Splits"] : undefined}>{splitName(id) ?? "Split"}</Title>
        <p className="big-address mono">
          {id}
          <CopyButton text={id} />
        </p>
      </div>
      <ul className="facts">
        <li className={verified === false ? "bad" : undefined}>
          {verified ? <BadgeCheck size={18} aria-hidden /> : verified === false ? <TriangleAlert size={18} aria-hidden /> : <CircleHelp size={18} aria-hidden />}
          {verified === null ? "Checking if it’s genuine" : verified ? "Genuine Ramal split" : "Not made by Ramal. Don’t assume it works the same."}
        </li>
        <li className={info.controller ? "bad" : undefined}>
          {info.controller ? <LockOpen size={18} aria-hidden /> : <Lock size={18} aria-hidden />}
          {info.controller ? (
            <span>
              Shares can be changed by <Addr value={info.controller} chars={4} copy={false} />
            </span>
          ) : (
            "Shares locked for good"
          )}
        </li>
        <li>
          <span className="fee-tick" aria-hidden />
          {pct(info.fee.bps)} fee, fixed
        </li>
      </ul>

      <div className="with-aside">
        <div>
          <div className="flow-head">
            <h2>Who gets paid</h2>
            <label>
              Wallet balance in
              <select value={token.symbol} onChange={(e) => setToken(config.tokens.find((t) => t.symbol === e.target.value)!)}>
                {config.tokens.map((t) => (
                  <option key={t.symbol}>{t.symbol}</option>
                ))}
              </select>
            </label>
          </div>
          <FlowRows shares={info.recipients.map((r) => r.share_bps)}>
            {info.recipients.map((r) => {
              const h = holdings[r.address];
              const local = getBook().find((b) => b.address === r.address);
              return (
                <li key={r.address}>
                  <div className="who">
                    <Addr value={r.address} />
                    {h && !h.trust && (
                      <span className="small muted">{token.native ? "New wallet. Its first payment has to be 1 XLM or more" : `This wallet hasn’t turned on ${token.symbol} yet`}</span>
                    )}
                  </div>
                  <strong className="num share">{pct(r.share_bps)}</strong>
                  <div className="money">
                    <span className="num">{h ? formatAmount(h.balance) : "…"}</span>
                    {h && h.pending > 0n && <span className="small held num">{formatAmount(h.pending)} waiting</span>}
                    {h && h.pending > 0n && !h.trust && !token.native && local && (
                      <button
                        className="btn small"
                        disabled={!!busy}
                        onClick={() =>
                          act("trust", `${local.name} can now receive ${token.symbol}`, async () => {
                            await friendbot(local.address);
                            return addTrustline(bookSigner(local), token.symbol, token.issuer!);
                          })
                        }
                      >
                        Turn on {token.symbol}
                      </button>
                    )}
                    {h && h.pending > 0n && h.trust && (
                      <button
                        className="btn small"
                        disabled={!signer || !!busy}
                        onClick={() => act("claim", "Waiting share sent", () => ramal.claim(signer!, id, token.contract, r.address))}
                      >
                        Send it
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </FlowRows>
        </div>

        <aside className="summary">
          <h2>Make a payment</h2>
          <form
            className="pay"
            onSubmit={(e) => {
              e.preventDefault();
              act("pay", `Paid ${amount} ${token.symbol}`, async () => ramal.pay(signer!, id, token.contract, parseAmount(amount, token.decimals)));
            }}
          >
            <label className="field">
              Amount in {token.symbol}
              <input className="amount" name="amount" autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" />
            </label>
            <button className="btn primary wide" disabled={!signer || !!busy}>
              {busy === "pay" && <Spinner />} Pay {token.symbol}
            </button>
          </form>
          {!signer && <p className="muted small"><a href={`#/signin/split/${id}`}>Sign in</a> to make a payment.</p>}
          {!token.native && (
            <p className="muted small">
              Get test USDC from{" "}
              <a href="https://faucet.circle.com" target="_blank" rel="noreferrer">
                Circle’s faucet
              </a>
              .
            </p>
          )}
          {error && <Notice kind="error">{error}</Notice>}
          {done && (
            <p className="done" role="status">
              {done.text}. <TxLink hash={done.hash} />
            </p>
          )}
          {distributable > 0n && (
            <Notice>
              <p>
                {formatAmount(distributable)} {token.symbol} came straight from a wallet and is waiting to be shared out. Anyone can release it.
              </p>
              <button className="btn small" disabled={!signer || !!busy} onClick={() => act("distribute", "Money shared out", () => ramal.distribute(signer!, id, token.contract))}>
                {busy === "distribute" && <Spinner />} Share it out
              </button>
            </Notice>
          )}
          {isMine && (
            <Notice kind="warn">
              <p>You can still change these shares. Lock them so everyone can count on theirs. This can’t be undone.</p>
              <button className="btn small" disabled={!!busy} onClick={() => act("lock", "Shares locked", () => ramal.lock(signer!, id))}>
                {busy === "lock" && <Spinner />} Lock for good
              </button>
            </Notice>
          )}
        </aside>
      </div>

      <section className="block">
        <h2>{week?.length ? "Payments in the last 7 days" : "Payments in the last two hours"}</h2>
        <PaymentsTable payments={payments} showSplit={false} external={!week} empty="No payments yet." />
      </section>
    </>
  );
}
