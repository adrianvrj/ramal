import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CreateRouter } from "./components/CreateRouter";
import { Dashboard } from "./components/Dashboard";
import { Developers } from "./components/Developers";
import { PaymentPage, PaymentsPage } from "./components/Payments";
import { PeoplePage, PersonPage } from "./components/People";
import { RouterView } from "./components/RouterView";
import { Shell } from "./components/Shell";
import { SignIn } from "./components/SignIn";
import { SplitsPage } from "./components/Splits";
import { TryIt } from "./components/TryIt";
import { Mark, Notice, Spinner } from "./components/ui";
import { balanceOrZero, config } from "./lib/ramal";
import { hasSession } from "./lib/session";
import { loadOverview, rememberSplit, savedSplits, type Overview } from "./lib/splits";
import { connect, restore, signOut, type Signer } from "./lib/wallet";

const TITLES: Record<string, string> = {
  "": "Home",
  payments: "Payments",
  payment: "Payment",
  splits: "Splits",
  split: "Split",
  people: "People",
  person: "Person",
  create: "New split",
  developers: "Developers",
  demos: "Demos",
};

const readPath = () => location.hash.replace(/^#\/?/, "").split("/");
const go = (path: string) => {
  location.hash = `/${path}`;
};

/** The product. Everything here is behind the sign-in, except looking at one split. */
export default function App() {
  const [[page, param, ...rest], setPath] = useState(readPath);
  const [signer, setSigner] = useState<Signer | null>(null);
  const [restoring, setRestoring] = useState(hasSession);
  const [xlm, setXlm] = useState<bigint | null>(null);
  const [connecting, setConnecting] = useState<Signer["kind"] | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  useEffect(() => {
    const onHash = () => setPath(readPath());
    addEventListener("hashchange", onHash);
    return () => removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
    document.title = signer || page === "split" ? `${TITLES[page] ?? "Home"} | Ramal` : "Sign in | Ramal";
  }, [page, param, signer]);
  useEffect(() => {
    restore()
      .then((s) => s && setSigner(s), () => undefined)
      .finally(() => setRestoring(false));
  }, []);
  // #/signin/split/C… goes back to that split once you are in.
  useEffect(() => {
    if (signer && page === "signin") go([param, ...rest].filter(Boolean).join("/"));
  }, [signer, page, param, rest]);

  const refreshBalance = useCallback(async () => {
    if (signer) setXlm(await balanceOrZero(config.tokens[0].contract, signer.address));
  }, [signer]);
  useEffect(() => {
    refreshBalance();
    const t = setInterval(refreshBalance, 10_000);
    return () => clearInterval(t);
  }, [refreshBalance]);

  const refreshOverview = useCallback(async () => {
    if (!signer) return;
    try {
      setOverview(await loadOverview(signer.address));
      setOverviewError(null);
    } catch (e) {
      setOverviewError(e instanceof Error ? e.message : String(e));
    }
  }, [signer]);
  useEffect(() => {
    refreshOverview();
    const t = setInterval(() => document.visibilityState === "visible" && refreshOverview(), 60_000);
    return () => clearInterval(t);
  }, [refreshOverview]);

  const signIn = async (kind: Signer["kind"]) => {
    setConnecting(kind);
    setWalletError(null);
    try {
      setSigner(await connect(kind));
    } catch (e) {
      setWalletError(e instanceof Error ? e.message : String(e));
    } finally {
      setConnecting(null);
    }
  };
  const leave = () => {
    signOut();
    setSigner(null);
    setXlm(null);
    setOverview(null);
    go("");
  };

  if (restoring) {
    return (
      <div className="splash" role="status" aria-label="Opening Ramal">
        <Mark size={36} />
      </div>
    );
  }

  const splitView = (
    <RouterView signer={signer} id={param || null} week={overview?.splits.some((s) => s.id === param) ? overview.payments.filter((p) => p.split === param) : undefined} onChange={refreshOverview} go={go} />
  );

  if (!signer) {
    // Anyone who is asked to pay a split can check it without an account.
    if (page === "split") {
      return (
        <div className="public">
          <header className="public-bar">
            <a className="logo" href="/">
              <Mark size={20} />
              Ramal
            </a>
            <a className="btn primary" href={`#/signin/split/${param ?? ""}`}>
              Sign in
            </a>
          </header>
          <main id="main" className="page">
            {splitView}
          </main>
        </div>
      );
    }
    return <SignIn busy={connecting} error={walletError} onVarial={() => signIn("varial")} onTest={() => signIn("demo")} />;
  }

  const withData = (render: (data: Overview) => ReactNode) =>
    overview ? (
      render(overview)
    ) : overviewError ? null : (
      <p className="muted">
        <Spinner /> Reading your payments from the network…
      </p>
    );

  const pages: Record<string, () => ReactNode> = {
    payments: () => withData((data) => <PaymentsPage data={data} />),
    payment: () => withData((data) => <PaymentPage data={data} id={param} />),
    splits: () => withData((data) => <SplitsPage data={data} />),
    split: () => splitView,
    people: () => withData((data) => <PeoplePage data={data} />),
    person: () => withData((data) => <PersonPage key={param} data={data} address={param} />),
    developers: () => <Developers splits={overview?.splits ?? []} />,
    demos: () => <TryIt signer={signer} routers={savedSplits(signer.address)} go={go} />,
    create: () => (
      <CreateRouter
        signer={signer}
        initial={/^\d+(-\d+)*$/.test(param ?? "") ? param.split("-").map(Number) : [70, 20, 10]}
        onCreated={(id, name) => {
          rememberSplit(signer.address, id, name);
          refreshBalance();
          refreshOverview();
        }}
        go={go}
      />
    ),
  };

  return (
    <Shell page={page} signer={signer} xlm={xlm} overview={overview} param={param} onLeave={leave}>
      {overviewError && <Notice kind="error">Couldn’t read your payments. {overviewError}. We’ll try again in a minute.</Notice>}
      {pages[page]?.() ?? withData((data) => <Dashboard data={data} xlm={xlm} />)}
    </Shell>
  );
}
