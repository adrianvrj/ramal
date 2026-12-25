import { useState } from "react";
import { config, explorer } from "../lib/ramal";
import type { SplitSummary } from "../lib/splits";
import { Code, WAYS } from "./Code";
import { Title, labelOf } from "./shared";
import { CopyButton } from "./ui";

const samples = (id: string, name: string) => [
  {
    ...WAYS[0],
    code: `import { Ramal, testnet, parseAmount } from "@ramal/sdk";

const ramal = new Ramal(testnet);
const router = "${id}"; // ${name}
const xlm = testnet.tokens[0].contract;

// signer: keypairSigner(secret, passphrase) or your user's wallet
await ramal.pay(signer, router, xlm, parseAmount("250"));`,
  },
  {
    ...WAYS[1],
    code: `use payment_router_interface::PaymentReceiverClient;

// ${name}
let router = Address::from_str(&e, "${id}");

token.transfer(&buyer, &router, &price);
let _ = PaymentReceiverClient::new(&e, &router)
    .try_on_receive(&e.current_contract_address(), &token.address, &price);`,
  },
  WAYS[2],
];

export function Developers({ splits }: { splits: SplitSummary[] }) {
  const [active, setActive] = useState(0);
  const [picked, setPicked] = useState("");
  const id = picked || splits[0]?.id || config.contracts.storefrontRouter;
  const way = samples(id, labelOf(id))[active];
  const contracts = [
    ["Creates splits", config.contracts.routerFactory],
    ["Example shop", config.contracts.storefront],
    ["XLM token", config.tokens[0].contract],
  ];
  return (
    <>
      <Title>Developers</Title>
      <section className="dev">
        <h2>Take payments with a split</h2>
        <p className="muted">In code, a split is called a router. The SDK is in the repository and isn’t on npm yet.</p>
        <div className="toolbar">
          <div className="filters" role="group" aria-label="Where you take payments">
            {WAYS.map((w, i) => (
              <button key={w.name} aria-pressed={i === active} onClick={() => setActive(i)}>
                {w.name}
              </button>
            ))}
          </div>
          {splits.length > 0 && active < 2 && (
            <select aria-label="Split to use in the code" value={id} onChange={(e) => setPicked(e.target.value)}>
              {splits.map((s) => (
                <option key={s.id} value={s.id}>
                  {labelOf(s.id)}
                </option>
              ))}
            </select>
          )}
        </div>
        <Code file={way.file} code={way.code} />
      </section>
      <section className="dev">
        <h2>Contracts on the test network</h2>
        <ul className="lines">
          {contracts.map(([label, address]) => (
            <li key={address}>
              <span>{label}</span>
              <span className="mono contract">
                <a href={explorer.address(address)} target="_blank" rel="noreferrer">
                  {address}
                </a>
                <CopyButton text={address} />
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
