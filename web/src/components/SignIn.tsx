import { Spinner, Mark, Notice } from "./ui";
import { COBALT, CORAL, MINT, SKY } from "../lib/palette";
import { DotFlow } from "./Flow";

export function SignIn({
  busy,
  error,
  onVarial,
  onTest,
}: {
  busy: "varial" | "demo" | null;
  error: string | null;
  onVarial: () => void;
  onTest: () => void;
}) {
  return (
    <div className="signin">
      <a className="logo" href="/" aria-label="Ramal website">
        <Mark />
        Ramal
      </a>
      <main className="signin-form">
        <h1>Sign in to Ramal</h1>
        <p>Your wallet is your account. There is no password or email to set up.</p>
        <div className="signin-options">
          <button className="btn primary wide" disabled={!!busy} onClick={onVarial}>
            {busy === "varial" && <Spinner />} Continue with Varial
          </button>
          <button className="btn wide" disabled={!!busy} onClick={onTest}>
            {busy === "demo" && <Spinner />} Try it with a test wallet
          </button>
        </div>
        {error && <Notice kind="error">{error}</Notice>}
        <p className="muted small">
          Varial is the Stellar wallet that used to be called Freighter. The test wallet is made for you in this browser and
          comes with play money.
        </p>
      </main>
      <div className="signin-art">
        <DotFlow
          lanes={[4, 8, 14, 22]}
          colors={[MINT, SKY, CORAL, COBALT]}
          ends={[0.1, 0.26, 0.47, 0.8]}
          endSize={0.34}
          trunk={[0.62, 0.62]}
          bend={[0.12, 0.88]}
          gap={11}
        />
      </div>
    </div>
  );
}
