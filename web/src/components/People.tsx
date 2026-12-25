import { useState } from "react";
import { explorer, pct, short } from "../lib/ramal";
import { peopleIn, type Overview } from "../lib/splits";
import { nameOf, setName } from "../lib/wallet";
import { PaymentsTable, SplitGlyph, Table, Title, labelOf, personOf, rowLink, totalText } from "./shared";
import { CopyButton } from "./ui";

export function PeoplePage({ data }: { data: Overview }) {
  const [query, setQuery] = useState("");
  const people = peopleIn(data);
  const q = query.trim().toLowerCase();
  const shown = people.filter((p) => !q || p.address.toLowerCase().includes(q) || nameOf(p.address)?.toLowerCase().includes(q));
  return (
    <>
      <Title>People</Title>
      <div className="toolbar">
        <input type="search" name="people" autoComplete="off" aria-label="Search people" placeholder="Search by name or address" value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>
      <Table
        items={shown}
        unit="person"
        empty={people.length ? "Nobody matches that search." : "Everyone your splits pay will be listed here."}
        head={
          <>
            <th>Name</th>
            <th className="wide-only">Splits</th>
            <th className="wide-only right">Payments, 7 days</th>
            <th className="right">Paid, 7 days</th>
          </>
        }
        row={(p) => (
          <tr key={p.address} {...rowLink(`#/person/${p.address}`)}>
            <td>
              <a className="cell" href={`#/person/${p.address}`}>
                <span>
                  <span className="strong">{nameOf(p.address) ?? "No name"}</span>
                  <span className="mono muted">{short(p.address, 6)}</span>
                </span>
              </a>
            </td>
            <td className="wide-only">
              {p.splits.slice(0, 2).map((s) => `${labelOf(s.id)} ${pct(s.bps)}`).join(", ")}
              {p.splits.length > 2 && ` and ${p.splits.length - 2} more`}
            </td>
            <td className="wide-only right num">{p.payments}</td>
            <td className="right num strong">{totalText(p.paid)}</td>
          </tr>
        )}
      />
    </>
  );
}

export function PersonPage({ data, address }: { data: Overview; address?: string }) {
  const person = peopleIn(data).find((p) => p.address === address);
  const [name, setLocal] = useState(() => (address && nameOf(address)) || "");
  if (!person) {
    return (
      <>
        <Title back={["#/people", "People"]}>Person not found</Title>
        <p>None of your splits pay this address.</p>
      </>
    );
  }
  return (
    <>
      <Title back={["#/people", "People"]}>{name.trim() || personOf(person.address)}</Title>
      <div className="record">
        <div>
          <section>
            <h2>Splits</h2>
            {person.splits.length ? (
              <ul className="lines">
                {person.splits.map((s) => (
                  <li key={s.id}>
                    <SplitGlyph shares={data.splits.find((x) => x.id === s.id)!.info.recipients.map((r) => r.share_bps)} size={20} />
                    <a href={`#/split/${s.id}`}>{labelOf(s.id)}</a>
                    <span className="num">{pct(s.bps)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">No longer in any of your splits.</p>
            )}
          </section>
          <section>
            <h2>Payments</h2>
            <PaymentsTable payments={data.payments.filter((p) => p.lines.some((l) => l.to === person.address))} empty="No payments in the last 7 days." />
          </section>
        </div>
        <dl className="details">
          <h2>Details</h2>
          <div>
            <dt>
              <label htmlFor="person-name">Name</label>
            </dt>
            <dd>
              <input
                id="person-name"
                maxLength={40}
                autoComplete="off"
                placeholder="Add a name"
                value={name}
                onChange={(e) => {
                  setLocal(e.target.value);
                  setName(person.address, e.target.value.trim());
                }}
              />
              <span className="muted">Saved in this browser only.</span>
            </dd>
          </div>
          <div>
            <dt>Address</dt>
            <dd className="mono">
              <a href={explorer.address(person.address)} target="_blank" rel="noreferrer">
                {short(person.address, 7)}
              </a>{" "}
              <CopyButton text={person.address} />
            </dd>
          </div>
          <div>
            <dt>Paid in the last 7 days</dt>
            <dd className="num">{totalText(person.paid, 7)}</dd>
          </div>
        </dl>
      </div>
    </>
  );
}
