import type { MedicineKey, SymptomKey, VisitType } from "../types";

export type LangCode = "hi" | "en" | "mr" | "bn" | "ta" | "te";

/**
 * Words the offline parser needs for one language, written in that language's
 * own script (they go through the same transliteration as the transcript, so
 * both sides always compare in one form). Everything here is ADDED to the
 * Hindi/English base vocabulary — mixed speech ("BP 140", "tablet") keeps working.
 */
export interface LangPack {
  /** Verb comes before the object ("stopped iron"), so look left for "missed"/"not". */
  verbFirst?: boolean;
  /** Number words. Tens + units are added ("90 5" → 95), "X 100" multiplies. */
  numbers?: [number, string[]][];
  yes: string[];
  no: string[];
  plan: string[];
  editLast: string[];
  question: string[];
  ordinals: [string[], string[], string[]];
  typeWords: Partial<Record<VisitType, string[]>>;
  symptoms: Partial<Record<SymptomKey, string[]>>;
  medicines: Partial<Record<MedicineKey, string[]>>;
  genericMed: string[];
  missed: string[];
  negation: string[];
  months: string[];
  days: string[];
  kilo: string[];
  gram: string[];
  weightWord: string[];
  bpWord: string[];
  bpSep: string[];
  qa: { duration: string[]; delivery: string[]; bp: string[]; weight: string[]; meds: string[] };
}
