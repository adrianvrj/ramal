import { Code, WAYS } from "./Code";
import { useState, useSyncExternalStore } from "react";
import { config, explorer, feePercent, pct, short } from "../lib/ramal";
import { sample } from "../lib/sample";
import { COBALT, CORAL, MINT, SKY, colorOf } from "../lib/palette";
import { DotFlow, FeeInDots, lanesFor } from "./Flow";

export function Home({ onUse }: { onUse: (percents: number[]) => void }) {
  return (
    <>
      <Hero />
      <How />
      <Product />
      <Templates onUse={onUse} />
      <Failures />
      <Pricing />
      <Integrate />
      <Status />
    </>
  );
}

const xlm = (units: bigint) => (Number(units) / 1e7).toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 });

// Where each stream arrives and the incoming payment sits, as fractions of the drawing's height.
const WIDE = { ends: [0.115, 0.265, 0.42, 0.745], fee: 0.95, endSize: 0.32, trunk: [0.795, 0.33], bend: [0.44, 0.94] } satisfies Shape;
// On phones the payment runs down the screen. Fractions count from the right edge.
const NARROW = { ends: [0.117, 0.264, 0.44, 0.7], fee: 0.92, endSize: 0.36, trunk: [0.48, 0.96], bend: [0.36, 0.94], down: true } satisfies Shape;
type Shape = { ends: number[]; fee: number; endSize: number; trunk: [number, number]; bend: [number, number]; down?: boolean };

const phone = matchMedia("(max-width: 700px)");
const usePhone = () =>
  useSyncExternalStore(
    (changed) => {
      phone.addEventListener("change", changed);
      return () => phone.removeEventListener("change", changed);
    },
    () => phone.matches,
  );

function Hero() {
  const shape: Shape = usePhone() ? NARROW : WIDE;
  const at = (end: number) => (shape.down ? { left: `${(1 - end) * 100}%` } : { top: `${end * 100}%` });
  const kept = sample.paid - sample.recipients.reduce((sum, r) => sum + r.got, 0n);
  return (
    <section className="hero">
      <div className="wrap hero-words">
        <h1>
          Split every payment <br />
          the moment it’s made
        </h1>
        <p>
          When a customer pays, Ramal sends the seller, the platform and every partner their share in the same transaction. On
          Stellar, for {feePercent}%.
        </p>
        <div className="actions">
          <a className="btn primary" href="/app/#/create">
            Create a split
          </a>
          <a className="btn" href="#how">
            See how it works
          </a>
        </div>
      </div>
      <figure className="hero-flow" aria-label="A testnet payment of 1,000 XLM, split between four recipients">
        <DotFlow
          lanes={lanesFor(sample.recipients.map((r) => r.bps), 40)}
          colors={[MINT, SKY, CORAL, COBALT]}
          ends={shape.ends}
          endSize={shape.endSize}
          trunk={shape.trunk}
          bend={shape.bend}
          gap={shape.down ? 12 : 7.5}
          down={shape.down}
          fee={shape.fee}
          calm=".hero-in"
        />
        <div className="hero-in">
          <strong>{Number(sample.paid / 10_000_000n).toLocaleString("en-US")} XLM</strong>
          <a href={explorer.tx(sample.hash)} target="_blank" rel="noreferrer">
            Testnet payment {short(sample.hash)}
          </a>
        </div>
        <ul className="hero-out">
          {sample.recipients.map((r, i) => (
            <li key={r.role} style={at(shape.ends[i])}>
              <span>
                {r.role} <span className="muted">{pct(r.bps)}</span>
              </span>
              <strong>{xlm(r.got)}</strong>
            </li>
          ))}
          <li className="hero-fee" style={at(shape.fee)}>
            <span>
              Ramal <span className="muted">{feePercent}%</span>
            </span>
            <strong>{xlm(kept)}</strong>
          </li>
        </ul>
      </figure>
    </section>
  );
}

const STEPS = [
  ["Choose who gets paid", "Add each person’s Stellar address and the percentage they should get."],
  ["Get one address", "That’s your split. Put it where you take payments: a store, an app, a contract."],
  ["Everyone is paid at once", "Each payment from your app is shared out in the same transaction. Nobody has to send anything on."],
];

/** Each step as the piece of the product it happens in. */
function StepArt({ step }: { step: number }) {
  const people = [
    ["Seller", 82],
    ["Marketplace", 10],
    ["Shipping", 5],
    ["Affiliate", 3],
  ] as const;
  return (
    <div className="step-art" aria-hidden="true">
      {step === 1 ? (
        <div className="step-card">
          <span className="muted">Your split’s address</span>
          <span className="mono step-address">{sample.router}</span>
          <span className="step-pay">Copy address</span>
        </div>
      ) : (
        <ul className="step-card">
          {people.map(([who, share], i) => (
            <li key={who}>
              <i style={{ background: colorOf(i) }} />
              {who}
              <span className="num">{step === 0 ? `${share}%` : xlm(sample.recipients[3 - i].got)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function How() {
  return (
    <section className="section" id="how">
      <div className="wrap">
        <h2>Set it up once and stop sending people their share</h2>
        <ol className="how">
          {STEPS.map(([title, text], i) => (
            <li key={title}>
              <StepArt step={i} />
              <h3>{title}</h3>
              <p>{text}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Integrate() {
  const [active, setActive] = useState(0);
  const way = WAYS[active];
  return (
    <section className="section" id="developers">
      <div className="wrap integrate">
        <div>
          <h2>Add it with a few lines of code</h2>
          <p className="lead">
            Ramal is a ready-made piece you connect to what you already have. You don’t write, test or maintain your own payment
            contract. In code, a split is called a router.
          </p>
          <div className="ways" role="group" aria-label="Choose where to add it">
            {WAYS.map((w, i) => (
              <button key={w.name} aria-pressed={i === active} onClick={() => setActive(i)}>
                <strong>{w.name}</strong>
                <span>{w.text}</span>
              </button>
            ))}
          </div>
        </div>
        <Code file={way.file} code={way.code} />
      </div>
    </section>
  );
}

function Product() {
  return (
    <section className="section product" id="dashboard">
      <div className="wrap">
        <h2>Know where every payment went</h2>
        <p className="lead">See what came in, who got what and what is still waiting. It is all read from the public Stellar network.</p>
        <figure>
          <picture>
            <source media="(max-width: 700px)" srcSet="/product-phone.webp" width={1170} height={1890} />
            <img src="/product.webp" width={2560} height={1640} loading="lazy" alt="A split called Online store in the Ramal app, with three people, their shares and the latest payments" />
          </picture>
        </figure>
      </div>
    </section>
  );
}

export const TEMPLATES = [
  { name: "Marketplaces", line: "The seller is paid and you keep your commission.", who: ["Seller", "Marketplace"], percents: [90, 10] },
  { name: "Freelance teams", line: "The client pays once and the whole team is paid.", who: ["Lead", "Design", "Code"], percents: [50, 30, 20] },
  { name: "Royalties", line: "Every sale pays everyone who made the song.", who: ["Artist", "Producer", "Writer", "Label"], percents: [50, 20, 15, 15] },
  { name: "Referrals", line: "Your partner earns the moment a sale closes.", who: ["Shop", "Referrer"], percents: [95, 5] },
];

function Templates({ onUse }: { onUse: (percents: number[]) => void }) {
  return (
    <section className="section tinted">
      <div className="wrap">
        <h2>Made for money that belongs to more than one person</h2>
        <p className="lead">Start from one of these and change anything. A split can pay up to 16 people.</p>
        <div className="templates">
          {TEMPLATES.map((t) => {
            const n = t.percents.length;
            return (
              <button key={t.name} onClick={() => onUse(t.percents)}>
                <DotFlow
                  lanes={lanesFor(t.percents.map((p) => p * 100), 20)}
                  colors={t.percents.map((_, i) => colorOf(i))}
                  ends={t.percents.map((_, i) => 0.06 + (0.88 * (i + 0.5)) / n)}
                  endSize={0.7 / n}
                  trunk={[0.5, 0.62]}
                  bend={[0.15, 0.85]}
                  gap={7}
                />
                <strong>{t.name}</strong>
                <span className="template-line">{t.line}</span>
                <span className="template-shares">
                  {t.who.map((w, i) => (
                    <span key={w}>
                      {w} <span className="num">{t.percents[i]}%</span>
                    </span>
                  ))}
                </span>
                <span className="template-go">Use this split</span>
              </button>
            );
          })}
        </div>
      </div>
    </section>
  );
}

const FAILURES = [
  ["Someone’s wallet can’t receive the money", "Everyone else is still paid. That share waits until its owner can collect it."],
  ["The amount doesn’t divide evenly", "Nothing gets lost. The last person on the list receives the remainder."],
  ["Someone tries to change the shares", "Once a split is locked nobody can edit it. That includes you, and it includes us."],
  ["A customer sends money straight from a wallet", "It waits at the split’s address until anyone releases it. It can only go to the people on the list."],
  ["You’re given an address you don’t know", "Look it up before you pay. You’ll see if it’s genuine, who it pays and what it charges."],
];

function Failures() {
  return (
    <section className="section" id="safeguards">
      <div className="wrap failures">
        <div>
          <h2>The hard parts are taken care of</h2>
          <p className="lead">Dividing a payment is easy until something goes wrong. This is what Ramal does when it does.</p>
        </div>
        <dl>
          {FAILURES.map(([when, then]) => (
            <div key={when}>
              <dt>{when}</dt>
              <dd>{then}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

const VOLUMES = [1_000, 5_000, 10_000, 25_000, 50_000, 100_000, 250_000, 500_000, 1_000_000];

function Pricing() {
  const [i, setI] = useState(3);
  const money = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2 })}`;
  return (
    <section className="section tinted" id="pricing">
      <div className="wrap pricing">
        <div>
          <h2>{feePercent}% of each payment</h2>
          <p className="lead">
            No monthly plan and no setup fee, only the small cost of using Stellar. Your rate is fixed when you create a split, and
            nobody can raise it afterwards.
          </p>
          <p className="lead">
            Taking your own commission is free: add yourself to the split. If one split pays into another, each charges its own
            fee.
          </p>
        </div>
        <div className="calc">
          <figure className="fee-dots" aria-label="2,000 dots, one of them amber: the share Ramal keeps">
            <FeeInDots />
          </figure>
          <p className="fee-key">If a payment were 2,000 dots, Ramal would keep the amber one.</p>
          <div className="calc-line">
            <label htmlFor="volume">You get paid each month</label>
            <output htmlFor="volume">{money(VOLUMES[i])}</output>
          </div>
          <input
            id="volume"
            type="range"
            min={0}
            max={VOLUMES.length - 1}
            value={i}
            style={{ "--at": `${(i / (VOLUMES.length - 1)) * 100}%` } as React.CSSProperties}
            aria-valuetext={money(VOLUMES[i])}
            onChange={(e) => setI(Number(e.target.value))}
          />
          <div className="calc-line total">
            <span>You pay Ramal</span>
            <strong>{money((VOLUMES[i] * config.fee.bps) / 10_000)}</strong>
          </div>
        </div>
      </div>
    </section>
  );
}

function Status() {
  return (
    <section className="section closing on-dark">
      <div className="wrap status">
        <div>
          <h2>Try it today with play money</h2>
          <p className="lead">
            Ramal runs on Stellar’s test network, so nothing you do costs real money. The contracts are tested but haven’t had an outside audit. Real payments come after that.
          </p>
        </div>
        <div className="actions">
          <a className="btn primary" href="/app/#/create">
            Create a split
          </a>
          <a className="btn" href="/app/#/demos">
            See the demos
          </a>
        </div>
      </div>
    </section>
  );
}
