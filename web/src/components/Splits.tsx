import { Lock, LockOpen, Plus } from "lucide-react";
import { useState } from "react";
import { short } from "../lib/ramal";
import type { Overview } from "../lib/splits";
import { Filters, SplitGlyph, Table, Title, labelOf, rowLink, totalText } from "./shared";

export function SplitsPage({ data }: { data: Overview }) {
  const [show, setShow] = useState<"all" | "locked" | "editable">("all");
  const locked = data.splits.filter((s) => !s.info.controller);
  const editable = data.splits.filter((s) => s.info.controller);
  return (
    <>
      <Title>Splits</Title>
      <div className="toolbar">
        <Filters
          label="Type"
          value={show}
          onChange={setShow}
          options={[
            ["all", "All", data.splits.length],
            ["locked", "Locked", locked.length],
            ["editable", "Editable", editable.length],
          ]}
        />
      </div>
      <Table
        items={{ all: data.splits, locked, editable }[show]}
        unit="split"
        empty={
          data.splits.length ? (
            "No splits of this type."
          ) : (
            <>
              <strong>No splits yet</strong>
              <p>A split is one address that shares every payment between the people you choose.</p>
              <a className="btn primary" href="#/create">
                <Plus size={16} aria-hidden /> New split
              </a>
            </>
          )
        }
        head={
          <>
            <th>Name</th>
            <th className="wide-only">Shares</th>
            <th className="wide-only">Type</th>
            <th className="wide-only right">Payments, 7 days</th>
            <th className="right">Received, 7 days</th>
          </>
        }
        row={(s) => (
          <tr key={s.id} {...rowLink(`#/split/${s.id}`)}>
            <td>
              <a className="cell" href={`#/split/${s.id}`}>
                <SplitGlyph shares={s.info.recipients.map((r) => r.share_bps)} size={24} />
                <span>
                  <span className="strong">{labelOf(s.id)}</span>
                  <span className="wide-only mono muted">{short(s.id, 6)}</span>
                  <span className="phone-only muted">
                    {s.info.controller ? "Editable" : "Locked"}, {s.info.recipients.length} people
                  </span>
                </span>
              </a>
            </td>
            <td className="wide-only num">
              {s.info.recipients.slice(0, 4).map((r) => `${r.share_bps / 100}%`).join(" / ")}
              {s.info.recipients.length > 4 && ` and ${s.info.recipients.length - 4} more`}
            </td>
            <td className="wide-only">
              <span className="with-icon">
                {s.info.controller ? <LockOpen size={14} aria-hidden /> : <Lock size={14} aria-hidden />}
                {s.info.controller ? "Editable" : "Locked"}
              </span>
            </td>
            <td className="wide-only right num">{s.payments}</td>
            <td className="right num strong">{totalText(s.received)}</td>
          </tr>
        )}
      />
    </>
  );
}
