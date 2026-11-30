import type { Extraction, MedicineEntry, MedicineKey, Patient, SymptomKey, VisitType } from "./types";
import { MEDICINES, SYMPTOMS } from "./vocab";
import { containsPhrase, findPhrase, nameScore, prepare, similarity, skeleton } from "./normalize";
import { getPack, type LangCode } from "./lang";

/**
 * Offline, rule-based understanding of what the ASHA said. It always runs —
 * on a dead network it is the only understanding available, and when the LLM
 * does answer, this result fills any field the LLM left empty.
 */

export type Intent =
  | { kind: "plan" }
  | { kind: "yes" }
  | { kind: "no" }
  | { kind: "editLast" }
  | { kind: "question"; text: string }
  | { kind: "visit"; text: string }
  | { kind: "empty" };

const YES = ["haan", "han", "ha", "haa", "ji haan", "ji", "sahi", "sahi hai", "theek", "theek hai", "thik hai", "yes", "ok", "okay", "bilkul", "hmm", "haan ji", "save", "save karo", "haan sahi hai"];
const NO = ["nahi", "nahin", "na", "no", "galat", "galat hai", "nahi nahi"];
const PLAN = ["aaj ka kaam", "kaam batao", "aaj ke visit", "aaj kya karna", "aaj ka plan", "today work", "aaj ki list", "aaj kahan jana"];
const EDIT_LAST = ["pichla visit badlo", "pichla badlo", "pichhla visit", "pichla visit", "last visit", "pichli entry", "pichla wala badlo", "pichla sudharo"];
const QUESTION_WORDS = ["kab tak", "kab", "kitna", "kitni", "kitne", "kya tha", "kaisa", "kaun", "batao", "bataiye"];

const hasDigits = (s: string) => /\d/.test(s);

export function detectIntent(raw: string, lang: LangCode = "hi"): Intent {
  const L = lexicon(lang);
  const text = prepare(raw, lang);
  if (!text) return { kind: "empty" };
  const sk = skeleton(text);
  const words = sk.split(" ");

  if (L.plan.some((p) => containsPhrase(text, p, 0.75))) return { kind: "plan" };
  if (L.editLast.some((p) => containsPhrase(text, p, 0.75))) return { kind: "editLast" };

  // Short "haan"/"nahi" answers. Longer sentences are treated as data/corrections.
  if (words.length <= 4 && !hasDigits(text)) {
    if (L.no.some((n) => sk === skeleton(n) || words[0] === skeleton(n))) return { kind: "no" };
    if (L.yes.some((y) => sk === skeleton(y) || words[0] === skeleton(y))) return { kind: "yes" };
  }

  if (!hasDigits(text) && L.question.some((q) => containsPhrase(text, q, 0.85))) {
    return { kind: "question", text };
  }
  return { kind: "visit", text };
}

/** Which of the offered patients she picked: "pehli", "doosri", "முதல்"… (-1 if none). */
export function detectOrdinal(raw: string, lang: LangCode = "hi"): number {
  const text = prepare(raw, lang);
  return lexicon(lang).ordinals.findIndex((list) => list.some((w) => containsPhrase(text, w)));
}

// ---------- field extraction ----------

const TYPE_WORDS: Record<VisitType, string[]> = {
  pregnancy: ["mahina", "mahine", "month", "garbh", "garbhvati", "pregnant", "pregnancy", "delivery", "prasav"],
  newborn: ["bachcha", "bachche", "bachchi", "baccha", "bacche", "baby", "navjat", "shishu", "nawjat", "beta", "beti"],
  tb: ["tb", "tibi", "teebee", "dots", "balgam", "kshay"],
  elderly: ["buzurg", "budhe", "budhi", "dada", "dadi", "nana", "nani"],
};

const GENERIC_MED = ["dawai", "davai", "dawa", "goli", "tablet", "medicine", "goliyan"];
const MISSED = ["band", "nahi li", "nahi le", "nahi kha", "nahi khayi", "chhod", "chhodi", "miss", "bhool", "bhul", "khatam", "ruk", "nahi khai"];
const NEGATION = new Set(["nahi", "nahin", "nai", "no", "na"]);

// ---------- vocabulary: Hindi/English base + the active language pack ----------

const ORDINALS: [string[], string[], string[]] = [
  ["pehli", "pahli", "pehla", "pahla", "first"],
  ["dusri", "doosri", "dusra", "doosra", "second"],
  ["tisri", "teesri", "tisra", "third"],
];
const BP_SEP = ["by", "bay", "bai", "ba", "upar", "over", "par", "slash", "baay", "bae"];
const BP_WORD = ["bp", "bipi", "bi pi", "blad presar"];
const KILO = ["kilo", "kilu", "kg", "kilogram", "kilogam", "k g"];
const GRAM = ["gram", "gam", "gm", "g"];
const WEIGHT_WORD = ["vajan", "vajn", "veigt", "vjan"];
const MONTHS = ["mahina", "mahine", "mahin", "month", "months", "mah"];
const DAYS = ["din", "dino", "day", "days"];

export interface Lexicon {
  lang: LangCode;
  verbFirst: boolean;
  yes: string[];
  no: string[];
  plan: string[];
  editLast: string[];
  question: string[];
  ordinals: [string[], string[], string[]];
  typeWords: Record<VisitType, string[]>;
  symptoms: Record<SymptomKey, string[]>;
  medicines: Record<MedicineKey, string[]>;
  genericMed: string[];
  missed: string[];
  negation: Set<string>;
  /** Regex alternations over skeleton forms. */
  re: { sep: string; bpWord: string; kilo: string; gram: string; weightWord: string; months: string; days: string };
  qa: { duration: string[]; delivery: string[]; bp: string[]; weight: string[]; meds: string[] };
}

const reAlt = (words: string[]) =>
  [...new Set(words.map((w) => skeleton(w)).filter(Boolean))]
    .sort((a, b) => b.length - a.length) // longest first so "kilogram" beats "kilo"
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "\\s*"))
    .join("|");

const lexicons = new Map<LangCode, Lexicon>();

/** Merge the base vocabulary with the language pack (cached per language). */
export function lexicon(lang: LangCode = "hi"): Lexicon {
  const hit = lexicons.get(lang);
  if (hit) return hit;
  const P = getPack(lang);
  const add = (base: string[], extra?: string[]) => [...base, ...(extra ?? [])];
  const symptoms = {} as Record<SymptomKey, string[]>;
  for (const [k, def] of Object.entries(SYMPTOMS) as [SymptomKey, (typeof SYMPTOMS)[SymptomKey]][]) {
    symptoms[k] = add([...def.words, def.hi], P?.symptoms[k]);
  }
  const medicines = {} as Record<MedicineKey, string[]>;
  for (const [k, def] of Object.entries(MEDICINES) as [MedicineKey, (typeof MEDICINES)[MedicineKey]][]) {
    medicines[k] = add(def.words, P?.medicines[k]);
  }
  const typeWords = {} as Record<VisitType, string[]>;
  for (const t of Object.keys(TYPE_WORDS) as VisitType[]) typeWords[t] = add(TYPE_WORDS[t], P?.typeWords[t]);

  const L: Lexicon = {
    lang,
    verbFirst: Boolean(P?.verbFirst),
    yes: add(YES, P?.yes),
    no: add(NO, P?.no),
    plan: add(PLAN, P?.plan),
    editLast: add(EDIT_LAST, P?.editLast),
    question: add(QUESTION_WORDS, P?.question),
    ordinals: ORDINALS.map((o, i) => add(o, P?.ordinals[i])) as [string[], string[], string[]],
    typeWords,
    symptoms,
    medicines,
    genericMed: add(GENERIC_MED, P?.genericMed),
    missed: add(MISSED, P?.missed),
    negation: new Set([...NEGATION, ...(P?.negation ?? []).map((w) => skeleton(w))]),
    re: {
      sep: reAlt(add(BP_SEP, P?.bpSep)),
      bpWord: reAlt(add(BP_WORD, P?.bpWord)),
      kilo: reAlt(add(KILO, P?.kilo)),
      gram: reAlt(add(GRAM, P?.gram)),
      weightWord: reAlt(add(WEIGHT_WORD, P?.weightWord)),
      months: reAlt(add(MONTHS, P?.months)),
      days: reAlt(add(DAYS, P?.days)),
    },
    qa: {
      duration: add(["kab tak", "kitne mahine", "kab khatam", "kitna baki", "kitni baki"], P?.qa.duration),
      delivery: add(["delivery", "dilivari", "prasav", "kab tak", "kitne mahine"], P?.qa.delivery),
      bp: add(["bp", "bipi", "blood pressure"], P?.qa.bp),
      weight: add(["vajan", "vazan", "weight"], P?.qa.weight),
      meds: add(["dawai", "davai", "goli", "tablet"], P?.qa.meds),
    },
  };
  lexicons.set(lang, L);
  return L;
}

function detectType(sk: string, L: Lexicon): VisitType | null {
  const words = sk.split(" ");
  // TB wins over generic month words ("TB ka chautha mahina").
  for (const t of ["tb", "newborn", "pregnancy", "elderly"] as VisitType[]) {
    if (L.typeWords[t].some((w) => findPhrase(words, w, 0.85) >= 0)) return t;
  }
  return null;
}

function detectName(words: string[], rawWords: string[], patients: Patient[]): string | null {
  let best: { word: string; s: number } | null = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.length < 3 || /\d/.test(w)) continue;
    for (const p of patients) {
      const first = skeleton(p.roman.split(" ")[0]);
      const s = nameScore(w, first);
      if (s >= 0.6 && (!best || s > best.s)) {
        // Include a following surname word if it matches the patient's surname.
        const sur = p.roman.split(" ")[1];
        const withSur = sur && words[i + 1] && similarity(words[i + 1], skeleton(sur)) >= 0.75;
        best = { word: withSur ? `${rawWords[i]} ${rawWords[i + 1]}` : rawWords[i], s };
      }
    }
  }
  if (best) return best.word;
  // Unknown name said like "Meena ji, ..." → return it so the app can ask "Kaun?".
  if (words.length >= 3 && /^[a-z]{3,}$/.test(words[0]) && ["ji", "ka", "ki", "ke"].includes(words[1])) {
    const known = [...Object.values(TYPE_WORDS).flat(), "bp", "bipi", "aaj", "vajan", "weight"].map(skeleton);
    if (!known.includes(words[0])) return rawWords[0];
  }
  return null;
}

function detectBp(sk: string, L: Lexicon): { sys: number | null; dia: number | null } {
  const sep = `(?:${L.re.sep})`;
  const bpWord = `(?:${L.re.bpWord})`;
  const m =
    sk.match(new RegExp(`(\\d{2,3})\\s*${sep}\\s*(\\d{2,3})`)) ??
    sk.match(new RegExp(`${bpWord}\\s*(?:hai|ka|tha|he|ha)?\\s*(\\d{2,3})\\s+(\\d{2,3})\\b`));
  if (m) return { sys: parseInt(m[1], 10), dia: parseInt(m[2], 10) };
  const single = sk.match(new RegExp(`${bpWord}\\s*(?:hai|ka|tha|he|ha)?\\s*(\\d{2,3})\\b`));
  if (single) return { sys: parseInt(single[1], 10), dia: null };
  return { sys: null, dia: null };
}

function detectWeight(sk: string, L: Lexicon): number | null {
  const { kilo, gram, weightWord } = L.re;
  let m = sk.match(new RegExp(`(\\d+(?:\\.\\d+)?)\\s*(?:${kilo})[a-z]*\\b(?:\\s*(\\d{2,3})\\s*(?:${gram})[a-z]*\\b)?`));
  if (m) return Math.round((parseFloat(m[1]) + (m[2] ? parseInt(m[2], 10) / 1000 : 0)) * 100) / 100;
  m = sk.match(new RegExp(`(\\d{3,4})\\s*(?:${gram})[a-z]*\\b`));
  if (m) return Math.round((parseInt(m[1], 10) / 1000) * 100) / 100;
  m = sk.match(new RegExp(`(?:${weightWord})\\s*(?:hai|ka|tha|he|ha)?\\s*(\\d+(?:\\.\\d+)?)`));
  if (m) {
    const v = parseFloat(m[1]);
    return v > 100 ? v / 1000 : v; // "vajan 2300" → grams
  }
  return null;
}

function detectPregMonth(sk: string, L: Lexicon): number | null {
  const m = sk.match(new RegExp(`(\\d{1,2})\\s*(?:th|va|vi|ve)?\\s*(?:${L.re.months})[a-z]*\\b`));
  if (!m) return null;
  const n = parseInt(m[1], 10);
  return n >= 1 && n <= 10 ? n : null;
}

/** "sujan nahi" / "வீக்கம் இல்லை" — and, for verb-first English, "no swelling". */
function negated(words: string[], start: number, end: number, L: Lexicon): boolean {
  const after = words.slice(end, end + 2);
  const before = L.verbFirst ? words.slice(Math.max(0, start - 2), start) : [];
  return [...after, ...before].some((w) => L.negation.has(w));
}

function detectSymptoms(words: string[], L: Lexicon): SymptomKey[] {
  const found: SymptomKey[] = [];
  for (const [key, phrases] of Object.entries(L.symptoms) as [SymptomKey, string[]][]) {
    for (const phrase of phrases) {
      const idx = findPhrase(words, phrase, 0.8);
      if (idx < 0) continue;
      const len = skeleton(phrase).split(" ").length;
      const phraseHasNeg = skeleton(phrase).split(" ").some((w) => L.negation.has(w));
      if (!phraseHasNeg && negated(words, idx, idx + len, L)) continue;
      found.push(key);
      break;
    }
  }
  return found;
}

function detectMedicines(words: string[], sk: string, type: VisitType | null, L: Lexicon): MedicineEntry[] {
  const meds: MedicineEntry[] = [];
  const missedIn = (from: number, to: number) => {
    const windowText = words.slice(Math.max(0, from), to).join(" ");
    return L.missed.some((m) => containsPhrase(windowText, m, 0.85));
  };
  // Hindi and the other Indian languages put the verb after the medicine ("iron band");
  // English puts it before ("stopped iron").
  const missedHere = (idx: number) => missedIn(idx, idx + 7) || (L.verbFirst && missedIn(idx - 4, idx));
  const daysMatch = sk.match(new RegExp(`(\\d{1,2})\\s*(?:${L.re.days})[a-z]*\\b`));
  const days = daysMatch ? parseInt(daysMatch[1], 10) : null;

  for (const [key, phrases] of Object.entries(L.medicines) as [MedicineKey, string[]][]) {
    if (key === "other") continue;
    for (const phrase of phrases) {
      const idx = findPhrase(words, phrase, 0.85);
      if (idx < 0) continue;
      const missed = missedHere(idx);
      meds.push({ name: key, status: missed ? "missed" : "taken", missedDays: missed ? days : null });
      break;
    }
  }
  if (meds.length === 0) {
    const idx = L.genericMed.map((g) => findPhrase(words, g, 0.85)).filter((i) => i >= 0).sort((a, b) => a - b)[0];
    if (idx !== undefined) {
      // Look both before and after "dawai": "teen din se dawai nahi li".
      const missed = missedIn(idx - 4, idx + 3) || missedHere(idx);
      meds.push({
        name: type === "tb" ? "tb_medicine" : "other",
        status: missed ? "missed" : "taken",
        missedDays: missed ? days : null,
      });
    }
  }
  return meds;
}

function detectNextAction(sk: string, lang: LangCode): string | null {
  if (/\b(phc|refer|rifar|aspatal|hospital|chc)\b/.test(sk)) return "PHC रेफर";
  if (/\b(dobara|fir se|phir se|agle hafte|kal aana)\b/.test(sk)) return "दोबारा विज़िट";
  // Bare "kal" (tomorrow) only in Hindi — Tamil "கால்" (leg) reads the same.
  if (lang === "hi" && /\bkal\b/.test(sk)) return "दोबारा विज़िट";
  return null;
}

export function parseFields(
  raw: string,
  patients: Patient[],
  contextType: VisitType | null = null,
  lang: LangCode = "hi",
): Extraction {
  const L = lexicon(lang);
  const p = prepare(raw, lang);
  const rawWords = p.split(" ");
  const sk = skeleton(p);
  const words = sk.split(" ");

  const patientName = detectName(words, rawWords, patients);
  const pregnancyMonth = detectPregMonth(sk, L);
  // A stated month with no other type word means pregnancy ("எட்டு மாதம்", "আট মাস") —
  // this is what tells the pregnant Sunita from the elderly one in every language.
  const visitType = detectType(sk, L) ?? (pregnancyMonth !== null ? "pregnancy" : null);
  const bp = detectBp(sk, L);

  return {
    patientName,
    visitType,
    pregnancyMonth,
    bpSystolic: bp.sys,
    bpDiastolic: bp.dia,
    weightKg: detectWeight(sk, L),
    symptoms: detectSymptoms(words, L),
    medicines: detectMedicines(words, sk, visitType ?? contextType, L),
    nextAction: detectNextAction(sk, lang),
  };
}

/** Bare answers to a targeted question, e.g. "140 by 95" after "BP kitna hai?", or "teen" after "kitne din?". */
export function parseBareNumber(raw: string, lang: LangCode = "hi"): number | null {
  const m = prepare(raw, lang).match(/(\d+(?:\.\d+)?)/);
  return m ? parseFloat(m[1]) : null;
}

/** True if the extraction carries any actual data. */
export function hasData(e: Extraction): boolean {
  return Boolean(
    e.patientName || e.pregnancyMonth || e.bpSystolic || e.bpDiastolic || e.weightKg ||
      e.symptoms.length || e.medicines.length || e.nextAction,
  );
}
