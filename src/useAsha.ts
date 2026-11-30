import { useCallback, useEffect, useReducer, useRef } from "react";
import type { AlertLevel, Extraction, Patient, Visit, VisitFields } from "./lib/types";
import { emptyFields } from "./lib/types";
import { detectIntent, detectOrdinal, hasData, parseBareNumber, parseFields } from "./lib/parser";
import { matchPatient } from "./lib/patients";
import { bpIsImpossible, checkDanger } from "./lib/rules";
import { callName, type MissingField } from "./lib/readback";
import { answerQuestion } from "./lib/qa";
import { loadData, newId, resetData, saveData, syncVisits, type AppData } from "./lib/store";
import { SEED_PATIENTS } from "./lib/patients";
import { canListen, listen, speak, stopListening, stopSpeaking, type Heard } from "./lib/speech";
import { checkLlm, llmExtract, mergeExtractions } from "./lib/llm";
import { todayRound } from "./lib/selectors";
import { nameScore, skeleton } from "./lib/normalize";
import { useI18n } from "./i18n";

export type Screen = "home" | "card" | "alerts" | "registers";

export type Pending =
  | null
  | { kind: "confirm" }
  | { kind: "missing"; field: MissingField }
  | { kind: "impossible"; field: "bp" | "weight" }
  | { kind: "pick"; candidates: Patient[]; prompt: string; reason: PickReason };

/** Why we're asking her to pick: no name said, two same names, a near-miss, or not on the list. */
export type PickReason = "which" | "ambiguous" | "unsure" | "none";

export interface Draft {
  fields: VisitFields;
  transcript: string[];
  editingVisitId: string | null;
  source: Visit["source"];
  /** Values she has explicitly confirmed despite looking impossible. */
  confirmedBp: string | null;
  confirmedWeight: number | null;
  /** Extraction waiting for a patient to be picked. */
  heldExtraction: Extraction | null;
}

export type Tone = "info" | "ask" | "warn" | AlertLevel;

/** The guided demo, scene by scene. Each scene shows one thing the app does. */
export const TOUR_SCENES = ["plan", "visit", "fix", "save", "anm", "tb", "ask", "offline"] as const;
export type TourScene = (typeof TOUR_SCENES)[number];
/** Elements the demo points at while it "taps" them. */
export type DemoFocus = "mic" | "anm" | "network" | null;

class TourAborted extends Error {}

interface State {
  data: AppData;
  screen: Screen;
  draft: Draft | null;
  pending: Pending;
  reply: { text: string; tone: Tone } | null;
  heard: string;
  listening: boolean;
  thinking: boolean;
  demo: boolean;
  /** Guided demo: current scene index (TOUR_SCENES.length = finished), or null when not touring. */
  tour: number | null;
  focus: DemoFocus;
  online: boolean;
  simulateOffline: boolean;
  llm: boolean;
  lastSavedId: string | null;
  unclearStreak: number;
  /** True while a tapped phrase (not the mic) is being handled — no auto-listen. */
  tapped: boolean;
  usedLlm: boolean;
}

function newDraft(source: Visit["source"]): Draft {
  return {
    fields: emptyFields(),
    transcript: [],
    editingVisitId: null,
    source,
    confirmedBp: null,
    confirmedWeight: null,
    heldExtraction: null,
  };
}

/** Merge a new extraction into the draft, touching only the fields she actually said. */
function mergeInto(f: VisitFields, e: Extraction): VisitFields {
  const out: VisitFields = { ...f, symptoms: [...f.symptoms], medicines: [...f.medicines] };
  if (e.pregnancyMonth !== null) out.pregnancyMonth = e.pregnancyMonth;
  if (e.bpSystolic !== null) {
    out.bpSystolic = e.bpSystolic;
    // A new systolic without a diastolic means the old diastolic is no longer trusted.
    out.bpDiastolic = e.bpDiastolic;
  } else if (e.bpDiastolic !== null) out.bpDiastolic = e.bpDiastolic;
  if (e.weightKg !== null) out.weightKg = e.weightKg;
  for (const s of e.symptoms) if (!out.symptoms.includes(s)) out.symptoms.push(s);
  for (const m0 of e.medicines) {
    const m = m0.name === "other" && out.visitType === "tb" ? { ...m0, name: "tb_medicine" as const } : m0;
    const i = out.medicines.findIndex((x) => x.name === m.name);
    if (i >= 0) out.medicines[i] = { ...m, missedDays: m.missedDays ?? out.medicines[i].missedDays ?? null };
    else out.medicines.push(m);
  }
  if (e.nextAction) out.nextAction = e.nextAction;
  return out;
}

/** Does a spoken name (any script, any case ending) refer to this patient? */
const samePatient = (spoken: string, p: Patient) => {
  const first = skeleton(p.roman.split(" ")[0]);
  return skeleton(spoken).split(" ").some((w) => nameScore(w, first) >= 0.75);
};

export function useAsha() {
  const [, bump] = useReducer((x: number) => x + 1, 0);
  // The language can change at any time; async conversation steps read the latest through this ref.
  const i18n = useI18n();
  const I = useRef(i18n);
  I.current = i18n;
  const V = () => I.current.voice;
  const lang = () => I.current.locale;
  const S = useRef<State>({
    data: loadData(),
    screen: "home",
    draft: null,
    pending: null,
    reply: null,
    heard: "",
    listening: false,
    thinking: false,
    demo: false,
    tour: null,
    focus: null,
    online: navigator.onLine,
    simulateOffline: false,
    llm: false,
    lastSavedId: null,
    unclearStreak: 0,
    tapped: false,
    usedLlm: false,
  });
  const s = S.current;
  const set = (patch: Partial<State>) => {
    Object.assign(S.current, patch);
    bump();
  };
  const isOnline = () => S.current.online && !S.current.simulateOffline;

  const persist = (data: AppData) => {
    // The guided demo runs on a throwaway copy; her real records are never written.
    if (S.current.tour === null) saveData(data);
    set({ data });
  };

  // ---------- speech out ----------
  /** True while the presenter skips a demo scene: no speech, no pauses. */
  const skipping = useRef(false);
  const say = async (text: string, tone: Tone = "info") => {
    set({ reply: { text, tone } });
    if (S.current.tour !== null && skipping.current) return;
    await speak(text, I.current.meta.bcp47);
  };

  // ---------- sync ----------
  const trySync = useCallback(async () => {
    if (!isOnline()) return;
    if (S.current.tour !== null) {
      // Demo copy: show the sync happening, without sending demo visits to the server.
      await new Promise((r) => setTimeout(r, 700));
      if (S.current.tour === null || !isOnline()) return;
      const d = S.current.data;
      persist({ ...d, visits: d.visits.map((v) => ({ ...v, synced: true })) });
      return;
    }
    const { visits, anmLog } = S.current.data;
    const ids = await syncVisits(visits, anmLog);
    if (ids.length) {
      const data = { ...S.current.data, visits: S.current.data.visits.map((v) => (ids.includes(v.id) ? { ...v, synced: true } : v)) };
      persist(data);
    }
  }, []);

  useEffect(() => {
    const on = () => {
      set({ online: true });
      void trySync();
      void checkLlm().then((llm) => set({ llm }));
    };
    const off = () => set({ online: false });
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    void checkLlm().then((llm) => set({ llm }));
    void trySync();
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, [trySync]);

  // ---------- conversation helpers ----------
  const patientById = (id: string | null) => S.current.data.patients.find((p) => p.id === id) ?? null;

  const planText = () => V().planText(todayRound(S.current.data));
  /** Join an optional lead-in ("Changed.") with the next line. */
  const lead = (prefix: string, text: string) => (prefix ? `${prefix} ${text}` : text);

  /** Decide what to say next for the current draft: impossible value → missing field → read-back. */
  const progress = async (prefix = ""): Promise<void> => {
    const d = S.current.draft;
    if (!d) return;
    const p = patientById(d.fields.patientId);
    if (!p) return;
    const f = d.fields;

    const bpKey = `${f.bpSystolic}/${f.bpDiastolic}`;
    if (bpIsImpossible(f.bpSystolic, f.bpDiastolic) && d.confirmedBp !== bpKey) {
      set({ pending: { kind: "impossible", field: "bp" }, screen: "card" });
      return ask(lead(prefix, V().fill(V().v.confirmBpOdd, { sys: f.bpSystolic ?? "?", dia: f.bpDiastolic ?? "?" })), "warn");
    }
    if (f.visitType === "newborn" && f.weightKg !== null && (f.weightKg < 0.5 || f.weightKg > 8) && d.confirmedWeight !== f.weightKg) {
      set({ pending: { kind: "impossible", field: "weight" }, screen: "card" });
      return ask(lead(prefix, V().fill(V().v.confirmWeightOdd, { kg: f.weightKg })), "warn");
    }

    // BP with only the top number → ask just for the bottom number.
    if ((f.visitType === "pregnancy" || f.visitType === "elderly") && f.bpSystolic !== null && f.bpDiastolic === null) {
      set({ pending: { kind: "missing", field: "bp" }, screen: "card" });
      return ask(lead(prefix, V().fill(V().v.askDia, { sys: f.bpSystolic })), "ask");
    }

    const miss = V().nextMissing(f, p);
    if (miss) {
      set({ pending: { kind: "missing", field: miss.field }, screen: "card" });
      return ask(lead(prefix, miss.question), "ask");
    }

    set({ pending: { kind: "confirm" }, screen: "card" });
    return ask(lead(prefix, V().readback(f, p)), "ask");
  };

  /** Speak, then (outside the demo) open the mic for her answer. */
  const ask = async (text: string, tone: Tone) => {
    // A demo step still finishing after the demo was closed must not open the mic.
    const touring = S.current.tour !== null;
    await say(text, tone);
    if (!touring && !S.current.demo && !S.current.tapped && canListen && S.current.unclearStreak < 2) {
      void listenOnce();
    }
  };

  const assignPatient = async (p: Patient, extraction: Extraction | null) => {
    const d = S.current.draft ?? newDraft("local");
    const fields: VisitFields = { ...d.fields, patientId: p.id, visitType: p.type };
    if (p.type === "pregnancy" && fields.pregnancyMonth === null) fields.pregnancyMonth = p.pregnancyMonth ?? null;
    const merged = extraction ? mergeInto(fields, extraction) : fields;
    set({ draft: { ...d, fields: merged, heldExtraction: null }, pending: null });
    await progress();
  };

  /** Resolve a spoken name to a patient, or ask "Kaun si Sunita?". Returns true if resolved. */
  const resolvePatient = async (e: Extraction, fullText: string): Promise<boolean> => {
    const patients = S.current.data.patients;
    if (!e.patientName) {
      set({
        pending: { kind: "pick", candidates: patients.filter((p) => p.scheduledToday), prompt: V().v.whichPatient, reason: "which" },
        draft: { ...(S.current.draft ?? newDraft("local")), heldExtraction: e },
        screen: "card",
      });
      await ask(V().v.whichPatientHelp, "ask");
      return false;
    }
    const m = matchPatient(e.patientName, patients, { visitType: e.visitType, fullText });
    if (m.kind === "exact") {
      await assignPatient(m.patient, e);
      return true;
    }
    const first = m.candidates[0] ? I.current.pname(m.candidates[0]).split(" ")[0] : "";
    const v = V().v;
    const prompt = m.kind === "ambiguous" ? V().fill(v.whichOne, { name: first }) : m.kind === "unsure" ? v.didYouMean : v.notFound;
    set({
      pending: { kind: "pick", candidates: m.candidates, prompt, reason: m.kind },
      draft: { ...(S.current.draft ?? newDraft("local")), heldExtraction: e },
      screen: "card",
    });
    await ask(prompt, "ask");
    return false;
  };

  // ---------- saving ----------
  const saveDraft = async () => {
    const d = S.current.draft;
    if (!d) return;
    const p = patientById(d.fields.patientId);
    if (!p || !d.fields.visitType) return;
    const alert = checkDanger(d.fields);
    const nextAction =
      d.fields.nextAction ??
      (alert.level === "red" ? "आज ही PHC रेफर" : alert.level === "orange" ? "2 दिन में दोबारा जांच" : "अगला नियमित विज़िट");
    const now = new Date().toISOString();
    const prev = d.editingVisitId ? S.current.data.visits.find((v) => v.id === d.editingVisitId) : undefined;
    const visit: Visit = {
      ...d.fields,
      nextAction,
      id: prev?.id ?? newId("v"),
      patientId: p.id,
      visitType: d.fields.visitType,
      createdAt: prev?.createdAt ?? now,
      updatedAt: now,
      alert,
      synced: false,
      source: d.source,
      transcript: d.transcript,
      anmNotifiedAt: prev?.anmNotifiedAt ?? null,
    };
    const patients = S.current.data.patients.map((x) => {
      if (x.id !== p.id) return x;
      const upd = { ...x };
      if (visit.bpSystolic !== null && visit.bpDiastolic !== null) upd.lastBp = { sys: visit.bpSystolic, dia: visit.bpDiastolic };
      if (visit.weightKg !== null) upd.lastWeightKg = visit.weightKg;
      if (visit.pregnancyMonth !== null && x.type === "pregnancy") upd.pregnancyMonth = visit.pregnancyMonth;
      return upd;
    });
    const visits = prev ? S.current.data.visits.map((v) => (v.id === prev.id ? visit : v)) : [visit, ...S.current.data.visits];
    persist({ ...S.current.data, patients, visits });
    set({ draft: null, pending: null, screen: "alerts", lastSavedId: visit.id });
    const v = V().v;
    const savedMsg = prev ? v.savedEdit : v.saved;
    const offlineMsg = isOnline() ? "" : ` ${v.savedOffline}`;
    await say(`${savedMsg} ${V().alertSpeech(alert, visit)}${offlineMsg}`, alert.level);
    void trySync();
  };

  const notifyAnm = async (visitId: string) => {
    const v = S.current.data.visits.find((x) => x.id === visitId);
    if (!v) return;
    const p = patientById(v.patientId);
    const at = new Date().toISOString();
    const entry = {
      id: newId("anm"),
      visitId,
      patientName: p ? callName(p) : v.patientId,
      message: `${p ? callName(p) : ""}: ${v.alert.title}`,
      at,
    };
    persist({
      ...S.current.data,
      visits: S.current.data.visits.map((x) => (x.id === visitId ? { ...x, anmNotifiedAt: at, synced: false } : x)),
      anmLog: [entry, ...S.current.data.anmLog],
    });
    await say(V().v.anmSent, "green");
    void trySync();
  };

  // ---------- the main router ----------
  const handleText = async (text: string) => {
    const st = S.current;
    const L = lang();
    const v = V().v;
    const intent = detectIntent(text, L);
    set({ unclearStreak: 0 });

    if (intent.kind === "empty") return ask(v.unclear, "warn");
    if (intent.kind === "plan") return say(planText(), "info");

    if (intent.kind === "editLast") {
      const last = [...st.data.visits].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
      if (!last) return say(v.noSavedVisit, "warn");
      const d = newDraft(last.source);
      d.fields = {
        patientId: last.patientId, visitType: last.visitType, pregnancyMonth: last.pregnancyMonth,
        bpSystolic: last.bpSystolic, bpDiastolic: last.bpDiastolic, weightKg: last.weightKg,
        symptoms: [...last.symptoms], medicines: [...last.medicines], nextAction: null,
      };
      d.transcript = [...last.transcript];
      d.editingVisitId = last.id;
      set({ draft: d });
      return progress(v.editOpened);
    }

    const pending = st.pending;

    // Answering "Kaun si Sunita?" — by name, by type, or "pehli/doosri".
    if (pending?.kind === "pick") {
      const c = pending.candidates;
      const ordinal = detectOrdinal(text, L);
      if (ordinal >= 0 && c[ordinal]) return assignPatient(c[ordinal], st.draft?.heldExtraction ?? null);
      if (intent.kind === "yes" && pending.reason === "unsure" && c[0]) {
        return assignPatient(c[0], st.draft?.heldExtraction ?? null);
      }
      const e = parseFields(text, c, null, L);
      const byType = e.visitType ? c.filter((p) => p.type === e.visitType) : [];
      if (byType.length === 1) return assignPatient(byType[0], st.draft?.heldExtraction ?? null);
      if (e.patientName) {
        const m = matchPatient(e.patientName, c, { visitType: e.visitType, fullText: text });
        if (m.kind === "exact") return assignPatient(m.patient, st.draft?.heldExtraction ?? null);
      }
      return ask(pending.prompt, "ask");
    }

    if (intent.kind === "question" && !(pending && st.draft)) {
      return say(answerQuestion(intent.text, st.data.patients, st.data.visits, V(), L), "info");
    }

    if (pending?.kind === "impossible" && st.draft) {
      if (intent.kind === "yes") {
        const f = st.draft.fields;
        set({
          draft: pending.field === "bp"
            ? { ...st.draft, confirmedBp: `${f.bpSystolic}/${f.bpDiastolic}` }
            : { ...st.draft, confirmedWeight: f.weightKg },
        });
        return progress();
      }
      if (intent.kind === "no") {
        const f = { ...st.draft.fields };
        if (pending.field === "bp") { f.bpSystolic = null; f.bpDiastolic = null; } else f.weightKg = null;
        set({ draft: { ...st.draft, fields: f } });
        return progress();
      }
    }

    if (pending?.kind === "missing" && st.draft) {
      const f = st.draft.fields;
      if (pending.field === "tbStatus" && (intent.kind === "yes" || intent.kind === "no")) {
        const medicines = [...f.medicines.filter((m) => m.name !== "tb_medicine"),
          { name: "tb_medicine" as const, status: intent.kind === "yes" ? "taken" as const : "missed" as const, missedDays: null }];
        set({ draft: { ...st.draft, fields: { ...f, medicines } } });
        return progress();
      }
      if (pending.field === "tbDays") {
        const n = parseBareNumber(text, L);
        if (n !== null) {
          const medicines = f.medicines.map((m) => (m.name === "tb_medicine" ? { ...m, missedDays: n } : m));
          set({ draft: { ...st.draft, fields: { ...f, medicines } } });
          return progress();
        }
      }
      if (pending.field === "bp" && f.bpSystolic !== null && f.bpDiastolic === null) {
        // "पचानवे" alone after "BP 140 बाय कितना?"
        const e = parseFields(text, st.data.patients, null, L);
        const n = e.bpSystolic === null ? parseBareNumber(text, L) : null;
        if (n !== null) {
          set({ draft: { ...st.draft, fields: { ...f, bpDiastolic: n } } });
          return progress();
        }
      }
      if (pending.field === "weight") {
        const e = parseFields(text, st.data.patients, null, L);
        const n = e.weightKg ?? parseBareNumber(text, L);
        if (n !== null) {
          set({ draft: { ...st.draft, fields: { ...f, weightKg: n > 100 ? n / 1000 : n } } });
          return progress();
        }
      }
    }

    if (pending?.kind === "confirm" && st.draft) {
      if (intent.kind === "yes") return saveDraft();
      if (intent.kind === "no") {
        set({ pending: { kind: "confirm" } });
        return ask(v.sayOnlyWrong, "ask");
      }
    }

    if (intent.kind === "yes" || intent.kind === "no") {
      return say(v.sayWhichPatient, "ask");
    }

    // ---- visit data (new visit, or a correction / answer to a missing field) ----
    const contextType = st.draft?.fields.visitType ?? null;
    const local = parseFields(text, st.data.patients, contextType, L);
    let e = local;
    if (!st.demo && isOnline() && st.llm) {
      set({ thinking: true });
      const remote = await llmExtract(text, st.data.patients, I.current.meta.bcp47);
      set({ thinking: false, usedLlm: Boolean(remote) });
      e = mergeExtractions(local, remote);
    }

    if (!hasData(e)) {
      return ask(st.draft ? lead(v.notUnderstood, st.pending?.kind === "missing" ? "" : v.sayWhatToChange).trim() : v.unclear, "warn");
    }

    const draft = st.draft ?? newDraft(st.demo ? "demo" : st.usedLlm ? "llm" : "local");
    draft.transcript = [...draft.transcript, text];
    if (S.current.usedLlm && draft.source === "local") draft.source = "llm";
    set({ draft });

    const current = patientById(draft.fields.patientId);
    const namesDifferentPatient =
      e.patientName && (!current || !samePatient(e.patientName, current));

    if (!current || namesDifferentPatient) {
      if (current && namesDifferentPatient) {
        // She named someone else mid-visit: start this visit fresh for the new name.
        set({ draft: { ...newDraft(draft.source), transcript: draft.transcript } });
      }
      await resolvePatient(e, text);
      return;
    }

    set({ draft: { ...draft, fields: mergeInto(draft.fields, { ...e, patientName: null }) } });
    const changed = pending?.kind === "confirm" ? v.changed : "";
    return progress(changed);
  };

  // ---------- mic ----------
  const handleHeard = async (h: Heard) => {
    const text = h.transcript;
    set({ heard: text });
    const intent = text ? detectIntent(text, lang()) : { kind: "empty" as const };
    const shortAnswer = intent.kind === "yes" || intent.kind === "no";
    const lowConfidence = h.confidence > 0 && h.confidence < 0.45;
    const tooShort = h.durationMs < 1000 && !shortAnswer && skeleton(text).split(" ").length < 2;
    if (!text || lowConfidence || tooShort) {
      // Keep whatever was already captured in the draft.
      set({ unclearStreak: S.current.unclearStreak + 1 });
      return ask(V().v.unclear, "warn");
    }
    await handleText(text);
  };

  const listenOnce = async () => {
    if (S.current.listening) return;
    stopSpeaking();
    set({ listening: true, heard: "" });
    try {
      const h = await listen((t) => set({ heard: t }), I.current.meta.bcp47);
      set({ listening: false });
      await handleHeard(h);
    } catch (err) {
      set({ listening: false });
      if ((err as Error).message === "mic-denied") await say(V().v.micDenied, "warn");
      else await say(V().v.noRecognition, "warn");
    }
  };

  const micTap = () => {
    if (S.current.demo) return;
    if (S.current.listening) {
      stopListening();
      return;
    }
    set({ unclearStreak: 0 });
    void listenOnce();
  };

  /** Run a phrase as if spoken (practice chips, demo). */
  const tapSeq = useRef(0);
  const utter = async (text: string) => {
    stopListening();
    stopSpeaking();
    const mine = ++tapSeq.current;
    set({ heard: text, tapped: true }); // tapped phrases don't auto-open the mic
    try {
      await handleText(text);
    } finally {
      // Only the latest tap clears the flag — an earlier tap finishing late must not re-enable the mic.
      if (tapSeq.current === mine) set({ tapped: false });
    }
  };

  // ---------- guided demo ----------
  const tourToken = useRef(0);
  const tourBackup = useRef<{ data: AppData; simulateOffline: boolean } | null>(null);
  const wakers = useRef(new Set<() => void>());

  /** A demo pause: cut short by Skip, and aborts the run if the demo was ended. */
  const beat = (ms: number, token: number) =>
    new Promise<void>((resolve, reject) => {
      const done = () => {
        clearTimeout(t);
        wakers.current.delete(done);
        if (tourToken.current !== token) reject(new TourAborted());
        else resolve();
      };
      const t = setTimeout(done, skipping.current ? 0 : ms);
      wakers.current.add(done);
    });
  const wakeAll = () => [...wakers.current].forEach((w) => w());

  const runDemo = async () => {
    if (S.current.tour === TOUR_SCENES.length) endTour(); // from the summary card: start over
    if (S.current.tour !== null) return;
    stopListening();
    stopSpeaking();
    const token = ++tourToken.current;
    tourBackup.current = { data: S.current.data, simulateOffline: S.current.simulateOffline };
    skipping.current = false;
    set({
      tour: 0, demo: true, focus: null, simulateOffline: false,
      data: { patients: structuredClone(SEED_PATIENTS), visits: [], anmLog: [] },
      draft: null, pending: null, screen: "home", reply: null, heard: "", lastSavedId: null, unclearStreak: 0,
    });
    const wait = (ms: number) => beat(ms, token);
    const script = () => V().v.demo;

    /** "Speak" a line: the mic lights up and the words stream in as a recogniser would return them. */
    const voice = async (text: string) => {
      set({ listening: true, heard: "", focus: "mic" });
      await wait(450);
      const words = text.split(" ");
      for (let i = 1; i <= words.length && !skipping.current; i++) {
        set({ heard: words.slice(0, i).join(" ") });
        await wait(110 + words[i - 1].length * 12);
      }
      set({ heard: text, listening: false, focus: null });
      await wait(300);
      await handleText(text);
    };

    const scenes: Record<TourScene, () => Promise<void>> = {
      plan: () => voice(script().plan),
      visit: () => voice(script().sentence),
      fix: () => voice(script().correction),
      save: () => voice(script().yes),
      anm: async () => {
        set({ focus: "anm" });
        await wait(1500);
        set({ focus: null });
        const id = S.current.lastSavedId;
        if (id) await notifyAnm(id);
      },
      tb: async () => {
        await voice(script().tb);
        await wait(700);
        await voice(script().yes);
      },
      ask: async () => {
        set({ screen: "home" });
        await voice(script().question);
      },
      offline: async () => {
        set({ focus: "network" });
        await wait(900);
        set({ simulateOffline: true, focus: null });
        await wait(600);
        await voice(script().baby);
        await wait(700);
        await voice(script().yes);
        await wait(1200);
        set({ focus: "network" });
        await wait(800);
        // Network back: everything saved on the phone goes up.
        set({ simulateOffline: false, focus: null });
        await trySync();
        await wait(600);
      },
    };

    try {
      for (let i = 0; i < TOUR_SCENES.length; i++) {
        skipping.current = false;
        set({ tour: i });
        await wait(1400); // a moment to read the caption
        await scenes[TOUR_SCENES[i]]();
        await wait(1600);
      }
      skipping.current = false;
      set({ tour: TOUR_SCENES.length, screen: "home", demo: false, listening: false, focus: null });
    } catch (e) {
      if (!(e instanceof TourAborted)) throw e;
    }
  };

  /** Presenter: jump to the end of the current scene (its results still land, just without the waiting). */
  const skipScene = () => {
    if (S.current.tour === null || S.current.tour >= TOUR_SCENES.length) return;
    skipping.current = true;
    stopSpeaking();
    wakeAll();
  };

  /** Leave the demo and put her own records back exactly as they were. */
  const endTour = () => {
    if (S.current.tour === null) return;
    tourToken.current++;
    skipping.current = true;
    stopSpeaking();
    wakeAll();
    const b = tourBackup.current;
    tourBackup.current = null;
    skipping.current = false;
    set({
      tour: null, demo: false, focus: null, listening: false,
      data: b?.data ?? S.current.data, simulateOffline: b?.simulateOffline ?? false,
      draft: null, pending: null, screen: "home", reply: null, heard: "", lastSavedId: null,
    });
  };

  const pickPatient = (p: Patient) => {
    stopListening();
    void assignPatient(p, S.current.draft?.heldExtraction ?? null);
  };

  const cancelDraft = () => {
    stopListening();
    stopSpeaking();
    set({ draft: null, pending: null, screen: "home", reply: { text: V().v.cancelled, tone: "info" } });
  };

  const confirmSave = () => {
    stopListening();
    void saveDraft();
  };

  const toggleOffline = () => {
    set({ simulateOffline: !S.current.simulateOffline });
    if (!S.current.simulateOffline) void trySync();
  };

  const reset = () => {
    stopListening();
    stopSpeaking();
    set({ data: resetData(), draft: null, pending: null, screen: "home", reply: null, heard: "", lastSavedId: null });
  };

  return {
    state: s,
    online: isOnline(),
    patientById,
    setScreen: (screen: Screen) => set({ screen }),
    micTap,
    utter,
    runDemo,
    skipScene,
    endTour,
    replayTour: () => {
      endTour();
      void runDemo();
    },
    pickPatient,
    confirmSave,
    cancelDraft,
    notifyAnm,
    toggleOffline,
    reset,
    sayPlan: () => say(planText(), "info"),
    repeat: () => s.reply && speak(s.reply.text, I.current.meta.bcp47),
  };
}

export type Asha = ReturnType<typeof useAsha>;
