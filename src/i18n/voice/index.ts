import type { DangerAlert, MedicineEntry, Patient, SymptomKey, VisitFields, VisitType } from "../../lib/types";
import type { LangCode } from "../../lib/lang";
import type { RoundStop } from "../../lib/selectors";
import { missingField, type MissingField } from "../../lib/readback";
import { hindiCount } from "../../lib/vocab";
import { hiVoice, type VoiceStrings } from "./hi";
import { enVoice } from "./en";
import { mrVoice } from "./mr";
import { bnVoice } from "./bn";
import { taVoice } from "./ta";
import { teVoice } from "./te";

export type { VoiceStrings } from "./hi";

const VOICES: Record<LangCode, VoiceStrings> = { hi: hiVoice, en: enVoice, mr: mrVoice, bn: bnVoice, ta: taVoice, te: teVoice };

export const fill = (tpl: string, vars: Record<string, string | number> = {}) =>
  tpl.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));

/** Screen-language helpers the spoken text reuses, so names and terms match what is shown. */
export interface UiHelpers {
  who: (p: Patient) => string;
  med: (m: MedicineEntry) => string;
  symptom: (k: SymptomKey) => string;
  task: (t: VisitType) => string;
  nextStep: (text: string | null) => string;
  longDate: (iso: string) => string;
}

/**
 * Everything the app speaks, in one language. Pure functions over the stored
 * data — the conversation logic (useAsha) decides WHAT to say, this decides HOW.
 */
export function makeVoice(code: LangCode, ui: UiHelpers) {
  const v = VOICES[code];
  // Hindi read-backs say small numbers as words ("आठ महीना"); other languages use digits, which TTS reads natively.
  const count = (n: number) => (code === "hi" ? hindiCount(n) : String(n));
  const end = code === "hi" || code === "bn" ? "।" : ".";
  const bp = (sys: number | null, dia: number | null) => fill(v.bpPair, { sys: sys ?? "?", dia: dia ?? "?" });

  return {
    code,
    v,
    fill,
    who: ui.who,
    count,
    bp,

    planText(round: RoundStop[]): string {
      const left = round.filter((r) => !r.visit).map((r) => r.patient);
      if (left.length === 0) return fill(v.plan.allDone, { n: round.length });
      const items = left.map((p) => fill(v.plan.item, { seed: p.task, who: ui.who(p), task: ui.task(p.type) }));
      const list = items.length > 1 ? `${items.slice(0, -1).join(", ")}, ${v.plan.and} ${items[items.length - 1]}` : items[0];
      const done = round.length - left.length;
      const progress = done > 0 ? ` ${fill(v.plan.progress, { done, left: left.length })}` : "";
      return `${fill(v.plan.intro, { n: round.length })}${progress} ${list}${end}`;
    },

    /** "सुनीता जी, आठ महीना, BP 140 बाय 95, पैर में सूजन, आयरन गोली बंद। सही है?" */
    readback(f: VisitFields, p: Patient): string {
      const parts: string[] = [ui.who(p)];
      if (f.visitType === "pregnancy" && f.pregnancyMonth) parts.push(fill(v.readback.month, { n: count(f.pregnancyMonth) }));
      if (f.bpSystolic !== null || f.bpDiastolic !== null) parts.push(fill(v.readback.bp, { sys: f.bpSystolic ?? "?", dia: f.bpDiastolic ?? "?" }));
      if (f.weightKg !== null) parts.push(fill(v.readback.weight, { kg: f.weightKg }));
      for (const s of f.symptoms) parts.push(ui.symptom(s));
      for (const m of f.medicines) parts.push(ui.med(m));
      if (f.nextAction) parts.push(ui.nextStep(f.nextAction));
      return `${parts.join(", ")}${end} ${v.readback.confirm}`;
    },

    /** The single next thing to ask for — never the whole sentence again. */
    nextMissing(f: VisitFields, p: Patient): { field: MissingField; question: string } | null {
      const field = missingField(f);
      if (!field) return null;
      const who = ui.who(p);
      const question =
        field === "bp" ? fill(v.askBp, { who })
        : field === "weight" ? v.askWeight
        : field === "tbStatus" ? fill(v.askTbStatus, { who })
        : v.askTbDays;
      return { field, question };
    },

    alertSpeech(alert: DangerAlert, f: VisitFields): string {
      const tpl = v.alert[alert.rule as keyof VoiceStrings["alert"]];
      if (!tpl) return alert.speech;
      const n = f.medicines.find((m) => m.name === "tb_medicine")?.missedDays ?? "";
      return fill(tpl, { n });
    },

    longDate: ui.longDate,
    med: ui.med,
  };
}

export type Voice = ReturnType<typeof makeVoice>;
