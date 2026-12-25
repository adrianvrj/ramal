import type { ReactNode } from "react";
import { config, explorer, short } from "../lib/ramal";
import { sample } from "../lib/sample";
import { TEMPLATES } from "./Home";
import { Mark } from "./ui";

const Out = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer">
    {children}
  </a>
);

function Column({ title, children }: { title: string; children: ReactNode[] }) {
  return (
    <div>
      <h2>{title}</h2>
      <ul>
        {children.map((link, i) => (
          <li key={i}>{link}</li>
        ))}
      </ul>
    </div>
  );
}

export function Footer({ signedIn }: { signedIn: boolean }) {
  const onChain = [
    ["Split creator", explorer.address(config.contracts.routerFactory), config.contracts.routerFactory],
    ["Example shop", explorer.address(config.contracts.storefront), config.contracts.storefront],
    ["Example split", explorer.address(sample.router), sample.router],
    ["Example payment", explorer.tx(sample.hash), sample.hash],
  ];
  return (
    <footer className="foot">
      <div className="wrap">
        <div className="foot-top">
          <div className="foot-brand">
            <a className="logo" href="/" aria-label="Ramal home">
              <Mark />
              Ramal
            </a>
            <p>Split payments on Stellar. One payment comes in and everyone gets their share.</p>
          </div>
          <nav className="foot-links" aria-label="Footer">
            <Column title="Product">
              <a href="#how">How it works</a>
              <a href="#dashboard">Dashboard</a>
              <a href="#safeguards">When something fails</a>
              <a href="#pricing">Pricing</a>
              <a href="/app/">{signedIn ? "Open dashboard" : "Sign in"}</a>
            </Column>
            <Column title="Use cases">
              {TEMPLATES.map((t) => (
                <a href={`/app/#/create/${t.percents.join("-")}`}>{t.name}</a>
              ))}
            </Column>
            <Column title="Developers">
              <a href="#developers">Add it to your app</a>
              <a href="/app/#/developers">Code and addresses</a>
              <a href="/app/#/demos">Live demos</a>
              <Out href="https://github.com/adrianvrj/ramal">GitHub</Out>
              <Out href="https://developers.stellar.org">Stellar docs</Out>
            </Column>
            <Column title="On the test network">
              {onChain.map(([name, href, id]) => (
                <Out href={href}>
                  {name} <span className="mono">{short(id)}</span>
                </Out>
              ))}
            </Column>
          </nav>
        </div>
        <div className="foot-end">
          <span>© 2026 Ramal</span>
          <span>Test network only. Not audited yet.</span>
        </div>
      </div>
    </footer>
  );
}
