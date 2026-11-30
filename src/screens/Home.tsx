import type { Asha } from "../useAsha";
import type { Patient, Visit } from "../lib/types";
import { todayRound } from "../lib/selectors";
import { useI18n } from "../i18n";
import { Icon } from "../ui/Icon";
import { LevelBadge, Tag, TypeTile } from "../ui/bits";

function PatientRow({ p, v }: { p: Patient; v?: Visit | null }) {
  const { s, pname, fact, time } = useI18n();
  return (
    <li className="prow">
      <TypeTile type={p.type} />
      <div className="prow-main">
        <div className="prow-title">
          <strong>{pname(p)}</strong>
          <span className="prow-fact">{fact(p)}</span>
        </div>
        <span className="prow-sub">{p.scheduledToday ? s.task[p.type] : s.type[p.type]}</span>
      </div>
      <div className="prow-end">
        {v ? (
          <>
            <LevelBadge level={v.alert.level} />
            <span className="prow-time">{time(v.createdAt)}</span>
          </>
        ) : p.scheduledToday ? (
          <Tag>{s.home.pending}</Tag>
        ) : null}
      </div>
    </li>
  );
}

export function Home({ a }: { a: Asha }) {
  const { s, fill } = useI18n();
  const st = a.state;
  const round = todayRound(st.data);
  const done = round.filter((r) => r.visit).length;
  const others = st.data.patients.filter((p) => !p.scheduledToday);

  return (
    <>
      <section className="panel summary">
        <div className="summary-top">
          <div>
            <h1 className="summary-title">{s.home.title}</h1>
            <p className="summary-sub">
              {done === round.length ? s.home.allDone : fill(s.home.progress, { left: round.length - done, done })}
            </p>
          </div>
          <div className="summary-figure" aria-label={`${done} / ${round.length}`}>
            <span className="num">{done}</span>
            <span className="den">/{round.length}</span>
          </div>
        </div>
        <div className="progress" aria-hidden>
          {round.map((r) => <span key={r.patient.id} className={r.visit ? `on lvl-${r.visit.alert.level}` : ""} />)}
        </div>
        <div className="summary-actions">
          <button className="btn btn-primary" onClick={() => void a.sayPlan()}>
            <Icon name="volume" size={18} /> {s.home.plan}
          </button>
          <button className="btn btn-secondary" onClick={() => void a.runDemo()} disabled={st.demo}>
            <Icon name="play" size={16} /> {s.home.demo}
          </button>
        </div>
      </section>

      <section className="group">
        <h2 className="group-title">{s.home.today}</h2>
        <ul className="list panel">
          {round.map(({ patient, visit }) => <PatientRow key={patient.id} p={patient} v={visit} />)}
        </ul>
      </section>

      {others.length > 0 && (
        <section className="group">
          <h2 className="group-title">{s.home.others}</h2>
          <ul className="list panel">
            {others.map((p) => <PatientRow key={p.id} p={p} />)}
          </ul>
        </section>
      )}
    </>
  );
}
