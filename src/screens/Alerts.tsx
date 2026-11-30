import { useState } from "react";
import type { Asha } from "../useAsha";
import type { AlertLevel, AnmNotification, Visit } from "../lib/types";
import { LEVEL_ORDER, alertCounts } from "../lib/selectors";
import { useI18n } from "../i18n";
import { Icon } from "../ui/Icon";
import { LevelBadge, Tag, TypeTile } from "../ui/bits";

const LEVELS: AlertLevel[] = ["red", "orange", "green"];

function AlertItem({ a, v, highlight }: { a: Asha; v: Visit; highlight: boolean }) {
  const { s, who, time, alertTitle, fill } = useI18n();
  const p = a.patientById(v.patientId);
  return (
    <article className={`alert lvl-${v.alert.level}${highlight ? " highlight" : ""}`}>
      <div className="alert-top">
        <LevelBadge level={v.alert.level} />
        <span className="alert-time"><Icon name="clock" size={14} /> {time(v.createdAt)}</span>
      </div>
      <h2 className="alert-title">{alertTitle(v)}</h2>
      <div className="alert-who">
        <TypeTile type={v.visitType} size="sm" />
        <strong>{p ? who(p) : v.patientId}</strong>
      </div>
      {(v.bpSystolic !== null || v.weightKg !== null || v.symptoms.length > 0) && (
        <div className="alert-data">
          {v.bpSystolic !== null && <span className="kv"><span>{s.visit.bp}</span><b>{v.bpSystolic}/{v.bpDiastolic ?? "?"}</b></span>}
          {v.weightKg !== null && <span className="kv"><span>{s.visit.weight}</span><b>{v.weightKg} kg</b></span>}
          {v.symptoms.map((x) => <Tag key={x}>{s.symptoms[x]}</Tag>)}
        </div>
      )}
      {v.alert.canNotifyAnm && (
        v.anmNotifiedAt ? (
          <p className="notified"><Icon name="checkCircle" size={16} /> {fill(s.alerts.notified, { time: time(v.anmNotifiedAt) })}</p>
        ) : (
          <button className="btn btn-danger" data-demo={highlight ? "anm" : undefined} onClick={() => void a.notifyAnm(v.id)}>
            <Icon name="send" size={16} /> {s.alerts.notify}
          </button>
        )
      )}
    </article>
  );
}

/** Rebuild the log line in the current language from the visit it points to. */
function LogRow({ a, n }: { a: Asha; n: AnmNotification }) {
  const { who, time, alertTitle } = useI18n();
  const v = a.state.data.visits.find((x) => x.id === n.visitId);
  const p = v ? a.patientById(v.patientId) : null;
  return (
    <li className="log-row">
      <Icon name="send" size={16} />
      <span className="grow">{v && p ? `${who(p)}: ${alertTitle(v)}` : n.message}</span>
      <span className="muted tnum">{time(n.at)}</span>
    </li>
  );
}

export function Alerts({ a }: { a: Asha }) {
  const { s } = useI18n();
  const st = a.state;
  const [filter, setFilter] = useState<AlertLevel | null>(null);
  const counts = alertCounts(st.data.visits);
  const visits = st.data.visits
    .filter((v) => !filter || v.alert.level === filter)
    .sort(
      (x, y) =>
        Number(y.id === st.lastSavedId) - Number(x.id === st.lastSavedId) ||
        LEVEL_ORDER[x.alert.level] - LEVEL_ORDER[y.alert.level] ||
        y.createdAt.localeCompare(x.createdAt),
    );

  return (
    <>
      <div className="segmented" role="group" aria-label={s.alerts.filter}>
        <button className={filter === null ? "active" : ""} aria-pressed={filter === null} onClick={() => setFilter(null)}>
          {s.alerts.all} <span className="seg-count">{st.data.visits.length}</span>
        </button>
        {LEVELS.map((l) => (
          <button key={l} className={`lvl-${l}${filter === l ? " active" : ""}`} aria-pressed={filter === l} onClick={() => setFilter(filter === l ? null : l)}>
            <span className="seg-dot" aria-hidden /> {s.level[l]} <span className="seg-count">{counts[l]}</span>
          </button>
        ))}
      </div>

      {visits.length === 0 ? (
        <section className="panel empty">
          <span className="empty-ico"><Icon name="bell" size={24} /></span>
          <h1>{filter ? s.alerts.emptyFilter : s.alerts.emptyNone}</h1>
          <p className="muted">{s.alerts.emptyBody}</p>
        </section>
      ) : (
        <div className="stack">{visits.map((v) => <AlertItem key={v.id} a={a} v={v} highlight={v.id === st.lastSavedId} />)}</div>
      )}

      {st.data.anmLog.length > 0 && (
        <section className="group">
          <h2 className="group-title">{s.alerts.log}</h2>
          <ul className="list panel">
            {st.data.anmLog.map((n) => <LogRow key={n.id} a={a} n={n} />)}
          </ul>
        </section>
      )}
    </>
  );
}
