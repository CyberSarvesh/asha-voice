import type { Patient, Visit } from "./types";
import type { LangCode } from "./lang";
import type { Voice } from "../i18n/voice";
import { containsPhrase } from "./normalize";
import { matchPatient } from "./patients";
import { lexicon, parseFields } from "./parser";

/**
 * Answers questions about patients purely from stored data — no guessing.
 * `text` is the prepared transcript; topics are matched with the language's
 * own question words, and the answer is spoken in that language.
 */
export function answerQuestion(text: string, patients: Patient[], visits: Visit[], voice: Voice, lang: LangCode): string {
  const { v, fill, who: whoOf, count, bp, med, longDate } = voice;
  const q = v.qa;
  const topics = lexicon(lang).qa;
  const has = (words: string[]) => words.some((p) => containsPhrase(text, p, 0.8));

  const e = parseFields(text, patients, null, lang);
  if (!e.patientName) return q.askWho;
  const m = matchPatient(e.patientName, patients, { visitType: e.visitType, fullText: text });
  if (m.kind !== "exact") return fill(q.unclearName, { name: e.patientName });
  const p = m.patient;
  const who = whoOf(p);
  const last = visits.filter((x) => x.patientId === p.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0];
  const tbLeft = (p.tbTotalMonths ?? 6) - (p.tbMonth ?? 0);

  if (p.type === "tb" && has(topics.duration)) {
    return tbLeft > 0 ? fill(q.tbLeft, { who, n: count(tbLeft) }) : fill(q.tbDone, { who });
  }
  if (p.type === "pregnancy" && has([...topics.delivery, ...topics.duration])) {
    const left = Math.max(0, 9 - (p.pregnancyMonth ?? 0));
    return fill(q.pregnancy, { who, m: count(p.pregnancyMonth ?? 0), n: count(left) });
  }
  if (has(topics.bp)) {
    const b = last?.bpSystolic != null ? { sys: last.bpSystolic, dia: last.bpDiastolic } : p.lastBp ? { sys: p.lastBp.sys, dia: p.lastBp.dia } : null;
    return b ? fill(q.lastBp, { who, bp: bp(b.sys, b.dia ?? null) }) : fill(q.noBp, { who });
  }
  if (has(topics.weight)) {
    const w = last?.weightKg ?? p.lastWeightKg;
    return w != null ? fill(q.lastWeight, { who, kg: w }) : fill(q.noWeight, { who });
  }
  if (has(topics.meds)) {
    if (p.type === "tb") return fill(q.tbCourse, { who, m: count(p.tbMonth ?? 0), n: count(tbLeft) });
    return last?.medicines.length ? fill(q.meds, { who, meds: last.medicines.map(med).join(", ") }) : fill(q.noMeds, { who });
  }
  if (last) return fill(q.lastVisit, { who, date: longDate(last.createdAt), title: voice.alertSpeech(last.alert, last).replace(/[।.!]+$/, "") });
  return fill(q.noVisits, { who });
}
