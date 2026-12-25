import { formatAmount } from "@ramal/sdk";
import { short, type ChainEvent } from "../lib/ramal";
import { nameOf } from "../lib/wallet";
import { TxLink } from "./ui";

const amount = (v: unknown) => (typeof v === "bigint" ? formatAmount(v) : "?");
const who = (v: unknown) => (typeof v === "string" ? (nameOf(v) ?? short(v)) : "?");

/** Contract events as sentences. Unknown events are left out. */
function describe(e: ChainEvent): string | null {
  const v = Array.isArray(e.value) ? e.value : [e.value];
  switch (e.name) {
    case "router_received":
      return `${amount(v[1])} came in from ${who(v[0])}`;
    case "router_paid":
      return `${who(e.topics[2])} got ${amount(v[0])}`;
    case "router_fee":
      return `Ramal’s fee, ${amount(v[0])}`;
    case "router_held":
      return `${amount(v[0])} is waiting for ${who(e.topics[2])}, who can’t receive it yet`;
    case "router_claimed":
      return `${who(e.topics[2])} collected ${amount(v[0])} that was waiting`;
    case "router_recipients":
      return "The shares were changed";
    case "router_ctrl_changed":
      return e.value ? `${who(e.value)} now controls the split` : "The split was locked";
    case "tw_rcv_hook":
      return v[2] ? "The escrow told the split it was paid" : "The split didn’t answer the escrow";
    default:
      return null;
  }
}

export function EventList({ events, links = true, empty = "No payments in the last two hours." }: { events: ChainEvent[]; links?: boolean; empty?: string }) {
  const lines = events.map((e) => ({ e, text: describe(e) })).filter((l) => l.text);
  if (!lines.length) return <p className="muted">{empty}</p>;
  return (
    <ul className="events">
      {lines.map(({ e, text }) => (
        <li key={e.id}>
          <span>{text}</span>
          {links && <TxLink hash={e.txHash} label="View" />}
        </li>
      ))}
    </ul>
  );
}
