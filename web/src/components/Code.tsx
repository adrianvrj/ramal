import { CopyButton } from "./ui";

export const WAYS = [
  {
    name: "Your app",
    text: "Two calls with our TypeScript SDK: create a split, then pay it.",
    file: "checkout.ts",
    code: `import { Ramal, testnet, parseAmount } from "@ramal/sdk";

const ramal = new Ramal(testnet);

// Once per seller, order or project
const { router } = await ramal.createRouter(signer, [
  { address: seller,      percent: 90 },
  { address: marketplace, percent: 10 },
]);

// Every payment after that
await ramal.pay(signer, router, usdc, parseAmount("250"));`,
  },
  {
    name: "Your contract",
    text: "Send the money, and everyone is paid in the same transaction.",
    file: "lib.rs",
    code: `use payment_router_interface::PaymentReceiverClient;

// Pay the router like any other address
token.transfer(&buyer, &router, &price);

// The split happens in this same transaction
let _ = PaymentReceiverClient::new(&e, &router)
    .try_on_receive(
        &e.current_contract_address(),
        &token.address,
        &price,
    );`,
  },
  {
    name: "An escrow",
    text: "Set the split as the receiver. Approving the work pays the team.",
    file: "escrow.rs",
    code: `// Set the router as the escrow's receiver
escrow.roles.receiver = router;

// When the client approves, release_funds pays the router
// and the router pays the team, in one transaction.
//
// Needs an escrow that calls on_receive. The demo uses one
// based on Trustless Work; it is not merged upstream.`,
  },
] as const;

export function Code({ file, code }: { file: string; code: string }) {
  return (
    <div className="code">
      <div className="code-head">
        <span>{file}</span>
        <CopyButton text={code} what="code" />
      </div>
      <pre tabIndex={0}>
        <code>{highlight(code)}</code>
      </pre>
    </div>
  );
}

/** Just enough colour to read by: comments and strings. */
function highlight(code: string) {
  return code.split(/(\/\/[^\n]*|"[^"\n]*")/).map((part, i) =>
    i % 2 ? (
      <span key={i} className={part.startsWith("//") ? "tok-comment" : "tok-string"}>
        {part}
      </span>
    ) : (
      part
    ),
  );
}
