import { useEffect, type ReactNode } from "react";
import type { Asha, Screen } from "../useAsha";
import { needsAttention, unsyncedCount } from "../lib/selectors";
import { canListen } from "../lib/speech";
import { LOCALES, LOCALE_IDS, useI18n } from "../i18n";
import { Icon, Logo, type IconName } from "./Icon";
import { Spoken, TONE_ICON } from "./bits";

export const patientNames = (a: Asha) => a.state.data.patients.map((p) => p.roman.split(" ")[0]);

/* ---------- app bar ---------- */
export function AppBar({ a, onLanguage }: { a: Asha; onLanguage: () => void }) {
  const { s, today, meta, fill } = useI18n();
  const st = a.state;
  const unsynced = unsyncedCount(st.data);
  return (
    <header className="appbar">
      <div className="brand">
        <Logo />
        <div className="brand-text">
          <span className="wordmark">आशा</span>
          <span className="date">{today()}</span>
        </div>
      </div>
      <div className="status">
        {st.demo && <span className="badge live" role="status"><span className="live-dot" /> {s.app.demo}</span>}
        <button className={`badge${a.online ? "" : " off"}`} data-demo="network" onClick={a.toggleOffline} aria-pressed={!a.online} title={s.app.offlineTest}>
          <Icon name={a.online ? "wifi" : "wifiOff"} size={16} />
          {a.online ? s.app.online : s.app.offline}
        </button>
        {/* Text only when something needs attention; all-synced is just the icon. */}
        <span className={`badge${unsynced ? " pending" : " ok icon-only"}`} role="status" aria-label={unsynced ? undefined : s.app.synced} title={s.app.synced}>
          <Icon name={unsynced ? "cloudUp" : "cloudOk"} size={16} />
          {unsynced > 0 && fill(s.app.pendingSync, { n: unsynced })}
        </span>
        <button className="badge lang" onClick={onLanguage} aria-label={s.app.language} title={s.app.language}>
          <Icon name="globe" size={16} /> {meta.short}
        </button>
      </div>
    </header>
  );
}

/* ---------- assistant status line ---------- */
export function Reply({ a }: { a: Asha }) {
  const { s, locale } = useI18n();
  const r = a.state.reply;
  if (!r) return null;
  return (
    <section key={r.text} className={`reply tone-${r.tone}`} aria-live="polite" lang={locale}>
      <span className="reply-icon"><Icon name={TONE_ICON[r.tone]} size={18} /></span>
      <p>{r.text}</p>
      <button className="icon-btn" onClick={() => void a.repeat()} aria-label={s.reply.replay} title={s.reply.replay}>
        <Icon name="volume" size={18} />
      </button>
    </section>
  );
}

/* ---------- voice command bar: the app's primary input ---------- */
export function CommandBar({ a, onOpen }: { a: Asha; onOpen: () => void }) {
  const { s } = useI18n();
  const st = a.state;
  const state = st.listening ? "on" : st.thinking ? "busy" : "";
  return (
    <div className={`command ${state}`}>
      <button className="cmd-text" onClick={onOpen} aria-label={s.cmd.open}>
        {st.listening && !st.heard ? (
          <span className="cmd-live">
            <span className="wave" aria-hidden>{Array.from({ length: 5 }, (_, i) => <i key={i} style={{ animationDelay: `${i * 0.12}s` }} />)}</span>
            {s.cmd.listening}
          </span>
        ) : st.heard ? (
          <span className="cmd-heard"><Spoken text={st.heard} names={patientNames(a)} /></span>
        ) : (
          <span className="cmd-placeholder">{canListen ? s.cmd.placeholder : s.cmd.placeholderNoMic}</span>
        )}
        {st.thinking && <span className="spinner" aria-label={s.cmd.thinking} />}
      </button>
      <button className="cmd-mic" data-demo="mic" onClick={a.micTap} disabled={st.demo} aria-label={st.listening ? s.cmd.stop : s.cmd.start} aria-pressed={st.listening}>
        {st.listening ? <span className="stop-sq" aria-hidden /> : <Icon name="mic" size={24} />}
      </button>
    </div>
  );
}

/* ---------- bottom sheet shell ---------- */
function BottomSheet({ title, open, onClose, children }: { title: string; open: boolean; onClose: () => void; children: ReactNode }) {
  const { s } = useI18n();
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" aria-hidden />
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={s.sheet.close}><Icon name="x" size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ---------- examples sheet (tap the command bar) ---------- */
export function ExamplesSheet({ a, open, onClose }: { a: Asha; open: boolean; onClose: () => void }) {
  const { s, voice, locale } = useI18n();
  const run = (fn: () => void) => () => { onClose(); fn(); };
  return (
    <BottomSheet title={s.sheet.examples} open={open} onClose={onClose}>
      <ul className="list">
        {voice.v.examples.map((t) => (
          <li key={t}>
            <button className="list-row" lang={locale} onClick={run(() => void a.utter(t))} disabled={a.state.demo}>
              <Icon name="chat" size={18} />
              <span className="grow">{t}</span>
              <Icon name="chevron" size={16} />
            </button>
          </li>
        ))}
      </ul>
      <div className="sheet-foot">
        <button className="btn btn-secondary" onClick={run(() => void a.runDemo())} disabled={a.state.demo}>
          <Icon name="play" size={16} /> {s.sheet.runDemo}
        </button>
        <button className="btn btn-danger-ghost" onClick={run(() => { if (window.confirm(s.sheet.resetConfirm)) a.reset(); })}>
          <Icon name="reset" size={16} /> {s.sheet.reset}
        </button>
      </div>
    </BottomSheet>
  );
}

/* ---------- language sheet ---------- */
export function LanguageSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { s, locale, setLocale, hasVoice } = useI18n();
  return (
    <BottomSheet title={s.lang.title} open={open} onClose={onClose}>
      <ul className="list" role="radiogroup" aria-label={s.lang.title}>
        {LOCALE_IDS.map((id) => (
          <li key={id}>
            <button
              className={`list-row lang-row${id === locale ? " active" : ""}`}
              role="radio"
              aria-checked={id === locale}
              lang={id}
              onClick={() => { setLocale(id); onClose(); }}
            >
              <span className="lang-short" aria-hidden>{LOCALES[id].short}</span>
              <span className="grow lang-name">
                {LOCALES[id].label}
                {!hasVoice(id) && <small className="lang-novoice" lang={locale}>{s.lang.noVoice}</small>}
              </span>
              <span className="muted" lang="en">{LOCALES[id].english}</span>
              {id === locale && <Icon name="check" size={18} />}
            </button>
          </li>
        ))}
      </ul>
      <p className="sheet-note"><Icon name="mic" size={16} /> {s.lang.note}</p>
    </BottomSheet>
  );
}

/* ---------- tab bar ---------- */
function Tab({ a, to, icon, label, count, dot, dotLabel }: { a: Asha; to: Screen; icon: IconName; label: string; count?: number; dot?: boolean; dotLabel?: string }) {
  const active = a.state.screen === to;
  return (
    <button className={`tabbtn${active ? " active" : ""}`} onClick={() => a.setScreen(to)} aria-current={active ? "page" : undefined}>
      <span className="tab-ico">
        <Icon name={icon} size={22} />
        {count ? <span className="count">{count}</span> : dot ? <span className="count dot" aria-label={dotLabel} /> : null}
      </span>
      <span className="tab-label">{label}</span>
    </button>
  );
}

export function TabBar({ a }: { a: Asha }) {
  const { s } = useI18n();
  return (
    <nav className="tabbar" aria-label={s.tab.nav}>
      <Tab a={a} to="home" icon="route" label={s.tab.home} />
      <Tab a={a} to="card" icon="visit" label={s.tab.visit} dot={Boolean(a.state.draft)} dotLabel={s.tab.draft} />
      <Tab a={a} to="alerts" icon="bell" label={s.tab.alerts} count={needsAttention(a.state.data)} />
      <Tab a={a} to="registers" icon="book" label={s.tab.registers} />
    </nav>
  );
}
