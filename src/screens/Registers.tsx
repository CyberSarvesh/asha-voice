import { useState, type ReactNode } from "react";
import type { Asha } from "../useAsha";
import type { Patient, Visit, VisitType } from "../lib/types";
import { newestFirst } from "../lib/selectors";
import { useI18n, type I18n } from "../i18n";
import { Icon } from "../ui/Icon";

type Tab = "pregnancy" | "newborn" | "tb" | "daily";

interface Col {
  head: string;
  cell: (v: Visit, p: Patient | null) => ReactNode;
}

/** Each register is a filter plus a column list — the same shape as the paper books. */
function registers(t: I18n): Record<Tab, { type: VisitType | null; cols: Col[] }> {
  const { s } = t;
  const meds = (v: Visit) => v.medicines.map(t.med).join(", ") || "—";
  const syms = (v: Visit) => v.symptoms.map((x) => s.symptoms[x]).join(", ") || "—";
  const bp = (v: Visit) => (v.bpSystolic !== null ? `${v.bpSystolic}/${v.bpDiastolic ?? "?"}` : "—");
  const kg = (v: Visit) => (v.weightKg !== null ? `${v.weightKg} kg` : "—");
  const tbMed = (v: Visit) => v.medicines.find((m) => m.name === "tb_medicine");
  const level: Col = { head: "", cell: (v) => <span className={`lvl-dot lvl-${v.alert.level}`} aria-label={s.level[v.alert.level]} /> };
  const who = (head: string): Col => ({ head, cell: (v, p) => <strong>{p ? t.who(p) : v.patientId}</strong> });
  const date: Col = { head: s.reg.date, cell: (v) => t.date(v.createdAt) };
  const next: Col = { head: s.reg.next, cell: (v) => t.nextStep(v.nextAction) };
  const summary = (v: Visit) =>
    [v.bpSystolic !== null ? `BP ${bp(v)}` : "", v.weightKg !== null ? kg(v) : "", v.symptoms.length ? syms(v) : "", v.medicines.length ? meds(v) : ""]
      .filter(Boolean).join(", ") || "—";

  return {
    pregnancy: {
      type: "pregnancy",
      cols: [level, who(s.reg.name), date, { head: s.reg.month, cell: (v) => v.pregnancyMonth ?? "—" }, { head: s.reg.bp, cell: bp },
        { head: s.reg.symptoms, cell: syms }, { head: s.reg.meds, cell: meds }, next],
    },
    newborn: {
      type: "newborn",
      cols: [level, who(s.reg.child), date, { head: s.reg.weight, cell: kg }, { head: s.reg.symptoms, cell: syms }, next],
    },
    tb: {
      type: "tb",
      cols: [level, who(s.reg.name), date,
        { head: s.reg.course, cell: (_v, p) => (p?.tbMonth ? `${p.tbMonth}/${p.tbTotalMonths}` : "—") },
        { head: s.reg.tbMed, cell: (v) => { const m = tbMed(v); return m ? <span className={`st ${m.status}`}>{m.status === "taken" ? s.reg.taken : s.reg.missed}</span> : "—"; } },
        { head: s.reg.missedDays, cell: (v) => tbMed(v)?.missedDays ?? "—" },
        { head: s.reg.symptoms, cell: syms }],
    },
    daily: {
      type: null,
      cols: [level, { head: s.reg.time, cell: (v) => `${t.date(v.createdAt)}, ${t.time(v.createdAt)}` }, who(s.reg.name),
        { head: s.reg.type, cell: (v) => s.type[v.visitType] }, { head: s.reg.summary, cell: summary },
        { head: s.reg.sync, cell: (v) => <span className={`sync${v.synced ? " ok" : ""}`} title={v.synced ? s.reg.synced : s.reg.unsynced}><Icon name={v.synced ? "cloudOk" : "cloudUp"} size={16} /></span> }],
    },
  };
}

const TABS: Tab[] = ["pregnancy", "newborn", "tb", "daily"];

export function Registers({ a }: { a: Asha }) {
  const t = useI18n();
  const { s } = t;
  const [tab, setTab] = useState<Tab>("pregnancy");
  const regs = registers(t);
  const reg = regs[tab];
  const visits = a.state.data.visits;
  const rows = visits.filter((v) => !reg.type || v.visitType === reg.type).sort(newestFirst);

  return (
    <>
      <div className="segmented" role="tablist" aria-label={s.reg.aria}>
        {TABS.map((id) => (
          <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>
            {s.reg[id]} <span className="seg-count">{visits.filter((v) => !regs[id].type || v.visitType === regs[id].type).length}</span>
          </button>
        ))}
      </div>

      <section className="panel ledger" role="tabpanel" aria-label={s.reg[tab]}>
        {rows.length === 0 ? (
          <p className="ledger-empty muted">{s.reg.empty}</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead><tr>{reg.cols.map((c, i) => <th key={i}>{c.head}</th>)}</tr></thead>
              <tbody>
                {rows.map((v) => {
                  const p = a.patientById(v.patientId);
                  return <tr key={v.id}>{reg.cols.map((c, j) => <td key={j}>{c.cell(v, p)}</td>)}</tr>;
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
