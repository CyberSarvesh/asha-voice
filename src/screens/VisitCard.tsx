import type { ReactNode } from "react";
import type { Asha } from "../useAsha";
import type { Visit } from "../lib/types";
import { useI18n } from "../i18n";
import { Icon, type IconName } from "../ui/Icon";
import { patientNames } from "../ui/Shell";
import { Spoken, Tag, TypeTile } from "../ui/bits";

const SOURCE_ICON: Record<Visit["source"], IconName> = { llm: "sparkle", demo: "play", local: "phone" };

/** An instrument-style readout: label, value, unit, and a state. */
function Readout({ icon, label, value, unit, state, hint }: { icon: IconName; label: string; value: ReactNode; unit?: string; state?: "flag" | "missing"; hint?: string }) {
  return (
    <div className={`readout${state ? ` ${state}` : ""}`}>
      <span className="ro-label"><Icon name={icon} size={16} /> {label}</span>
      <span className="ro-value">
        {value}
        {unit && <small>{unit}</small>}
      </span>
      {state && hint && <span className="ro-hint">{hint}</span>}
    </div>
  );
}

export function VisitCard({ a }: { a: Asha }) {
  const { s, who, pname, fact, med, nextStep, voice, locale } = useI18n();
  const st = a.state;
  const d = st.draft;

  if (st.pending?.kind === "pick") {
    return (
      <section className="panel record">
        <div className="record-pad">
          <h1 className="record-q">{s.visit.pickTitle}</h1>
          <p className="muted">{s.visit.pickHint}</p>
        </div>
        <ul className="list">
          {st.pending.candidates.map((p) => (
            <li key={p.id}>
              <button className="list-row" onClick={() => a.pickPatient(p)}>
                <TypeTile type={p.type} />
                <span className="grow prow-main">
                  <strong>{pname(p)}</strong>
                  <span className="prow-sub">{s.type[p.type]}, {fact(p)}</span>
                </span>
                <Icon name="chevron" size={16} />
              </button>
            </li>
          ))}
        </ul>
        <footer className="record-foot">
          <button className="btn btn-ghost" onClick={a.cancelDraft}>{s.visit.cancel}</button>
        </footer>
      </section>
    );
  }

  if (!d || !d.fields.patientId) {
    return (
      <section className="panel empty">
        <span className="empty-ico"><Icon name="mic" size={26} /></span>
        <h1>{s.visit.emptyTitle}</h1>
        <p className="muted">{s.visit.emptyBody}</p>
        <blockquote className="example" lang={locale}>
          <Spoken text={voice.v.demo.sentence} names={patientNames(a)} />
        </blockquote>
      </section>
    );
  }

  const p = a.patientById(d.fields.patientId)!;
  const f = d.fields;
  const type = f.visitType ?? p.type;
  const missing = st.pending?.kind === "missing" ? st.pending.field : null;
  const impossible = st.pending?.kind === "impossible" ? st.pending.field : null;
  const srcLabel = d.source === "llm" ? s.visit.srcLlm : d.source === "demo" ? s.visit.srcDemo : s.visit.srcLocal;
  const highBp = (f.bpSystolic ?? 0) >= 140 || (f.bpDiastolic ?? 0) >= 90;
  const lowWeight = type === "newborn" && f.weightKg !== null && f.weightKg < 2.5;
  const bpMissing = missing === "bp" || impossible === "bp";
  const wMissing = missing === "weight" || impossible === "weight";

  return (
    <article className="panel record">
      <header className="record-head">
        <TypeTile type={type} size="lg" />
        <div className="grow">
          <h1>{who(p)}</h1>
          <span className="muted">{s.type[type]}, {fact(p)}</span>
        </div>
        <div className="record-meta">
          {d.editingVisitId && <Tag tone="warn"><Icon name="pencil" size={14} /> {s.visit.editing}</Tag>}
          <Tag tone="info"><Icon name={SOURCE_ICON[d.source] ?? "phone"} size={14} /> {srcLabel}</Tag>
        </div>
      </header>

      <div className="readouts">
        {type === "pregnancy" && (
          <Readout icon="calendar" label={s.visit.month} value={f.pregnancyMonth ?? "—"} unit={f.pregnancyMonth ? s.visit.unitMonth : undefined} />
        )}
        {(type !== "newborn" || f.bpSystolic !== null) && (
          <Readout
            icon="activity"
            label={s.visit.bp}
            value={f.bpSystolic !== null ? <>{f.bpSystolic}<span className="slash">/</span>{f.bpDiastolic ?? "?"}</> : "—"}
            unit={f.bpSystolic !== null ? "mmHg" : undefined}
            state={bpMissing ? "missing" : highBp ? "flag" : undefined}
            hint={bpMissing ? s.visit.missing : s.visit.high}
          />
        )}
        {(type === "newborn" || f.weightKg !== null) && (
          <Readout
            icon="scale"
            label={s.visit.weight}
            value={f.weightKg ?? "—"}
            unit={f.weightKg !== null ? "kg" : undefined}
            state={wMissing ? "missing" : lowWeight ? "flag" : undefined}
            hint={wMissing ? s.visit.missing : s.visit.low}
          />
        )}
      </div>

      <dl className="facts">
        <div className={missing === "tbStatus" || missing === "tbDays" ? "missing" : ""}>
          <dt><Icon name="pill" size={16} /> {s.visit.meds}</dt>
          <dd>
            {f.medicines.length ? f.medicines.map((m) => (
              <Tag key={m.name} tone={m.status === "missed" ? "bad" : "good"}>{med(m)}</Tag>
            )) : <span className="muted">{s.visit.notRecorded}</span>}
          </dd>
        </div>
        <div>
          <dt><Icon name="thermo" size={16} /> {s.visit.symptoms}</dt>
          <dd>{f.symptoms.length ? f.symptoms.map((x) => <Tag key={x}>{s.symptoms[x]}</Tag>) : <span className="muted">{s.visit.none}</span>}</dd>
        </div>
        {f.nextAction && (
          <div>
            <dt><Icon name="arrow" size={16} /> {s.visit.next}</dt>
            <dd>{nextStep(f.nextAction)}</dd>
          </div>
        )}
      </dl>

      {d.transcript.length > 0 && (
        <figure className="transcript">
          <figcaption>{s.visit.youSaid}</figcaption>
          {d.transcript.map((t, i) => <p key={i}><Spoken text={t} names={patientNames(a)} /></p>)}
        </figure>
      )}

      <footer className="record-foot">
        <button className="btn btn-ghost" onClick={a.cancelDraft}>{s.visit.cancel}</button>
        {st.pending?.kind === "confirm" && (
          <>
            <button className="btn btn-secondary" onClick={a.micTap}><Icon name="mic" size={18} /> {s.visit.fix}</button>
            <button className="btn btn-primary" onClick={a.confirmSave}><Icon name="check" size={18} /> {s.visit.save}</button>
          </>
        )}
      </footer>
    </article>
  );
}
