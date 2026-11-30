import type { MedicineEntry, Patient, VisitFields } from "./types";
import { MEDICINES } from "./vocab";

/*
 * Language-independent pieces of the read-back. The spoken sentences
 * themselves live in src/i18n/voice (one catalog per language). These Hindi
 * forms are what gets STORED (ANM log text, audit), so records stay uniform.
 */

export const callName = (p: Patient) =>
  p.type === "newborn" && p.motherName ? `${p.motherName} जी का बच्चा` : `${p.name.split(" (")[0]} जी`;

export const medText = (m: MedicineEntry) => {
  const name = MEDICINES[m.name].hi;
  if (m.status === "taken") return `${name} ले रहे हैं`;
  return m.missedDays ? `${name} ${m.missedDays} दिन से बंद` : `${name} बंद`;
};

export const bpText = (sys: number | null, dia: number | null) =>
  sys !== null && dia !== null ? `${sys} बाय ${dia}` : sys !== null ? `${sys} बाय ?` : "—";

export type MissingField = "bp" | "weight" | "tbStatus" | "tbDays";

/** Which required field is still missing for this visit type, if any. */
export function missingField(f: VisitFields): MissingField | null {
  if ((f.visitType === "pregnancy" || f.visitType === "elderly") && (f.bpSystolic === null || f.bpDiastolic === null)) return "bp";
  if (f.visitType === "newborn" && f.weightKg === null) return "weight";
  if (f.visitType === "tb") {
    const tb = f.medicines.find((m) => m.name === "tb_medicine");
    if (!tb) return "tbStatus";
    if (tb.status === "missed" && !tb.missedDays) return "tbDays";
  }
  return null;
}
