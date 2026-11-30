import { useEffect } from "react";
import { TOUR_SCENES, type Asha } from "../useAsha";
import { useI18n } from "../i18n";
import { Icon } from "./Icon";

/**
 * The guided demo's caption card. It sits above the command bar so the eye moves
 * between what the app claims (caption) and what it does (screen, voice, words).
 * Keys: → skips the scene, Esc ends the demo.
 */
export function TourCard({ a }: { a: Asha }) {
  const { s } = useI18n();
  const i = a.state.tour;
  const total = TOUR_SCENES.length;
  const finished = i === total;

  useEffect(() => {
    if (i === null) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") a.endTour();
      else if (e.key === "ArrowRight") a.skipScene();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [i, a]);

  if (i === null) return null;

  if (finished) {
    const d = a.state.data;
    const danger = d.visits.filter((v) => v.alert.level === "red").length;
    return (
      <section className="tour done" role="status" aria-live="polite">
        <div className="tour-head">
          <span className="tour-check"><Icon name="checkCircle" size={18} /></span>
          <h2 className="tour-title">{s.tour.doneTitle}</h2>
        </div>
        <ul className="tour-stats">
          <li><b>{d.visits.length}</b> {s.tour.stat.visits}</li>
          <li className="bad"><b>{danger}</b> {s.tour.stat.danger}</li>
          <li><b>{d.anmLog.length}</b> {s.tour.stat.anm}</li>
          <li className="good"><Icon name="cloudOk" size={16} /> {s.tour.stat.sync}</li>
        </ul>
        <p className="tour-desc"><Icon name="shield" size={14} /> {s.tour.doneBody}</p>
        <div className="tour-actions">
          <button className="btn btn-ghost" onClick={a.replayTour}><Icon name="reset" size={16} /> {s.tour.again}</button>
          <button className="btn btn-primary" onClick={a.endTour}>{s.tour.close}</button>
        </div>
      </section>
    );
  }

  const key = TOUR_SCENES[i];
  const scene = s.tour.scenes[key];
  return (
    <section className="tour" aria-live="polite" aria-label={s.tour.label}>
      <div className="tour-head">
        <span className="tour-count tnum">{i + 1}<span>/{total}</span></span>
        <ol className="tour-steps" aria-hidden>
          {TOUR_SCENES.map((k, j) => <li key={k} className={j < i ? "past" : j === i ? "now" : ""} />)}
        </ol>
        <button className="tour-btn" onClick={a.skipScene} aria-label={s.tour.skip} title={`${s.tour.skip} (→)`}>
          {s.tour.skip} <Icon name="chevron" size={14} />
        </button>
        <button className="icon-btn" onClick={a.endTour} aria-label={s.tour.end} title={`${s.tour.end} (Esc)`}>
          <Icon name="x" size={16} />
        </button>
      </div>
      {/* keyed so each new scene's caption animates in */}
      <div key={key} className="tour-body">
        <h2 className="tour-title">{scene.t}</h2>
        <p className="tour-desc">{scene.d}</p>
      </div>
    </section>
  );
}
