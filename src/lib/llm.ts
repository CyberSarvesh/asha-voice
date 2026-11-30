import type { Extraction, Patient } from "./types";

let llmAvailable: boolean | null = null;

export async function checkLlm(): Promise<boolean> {
  try {
    const r = await fetch("/api/health", { signal: AbortSignal.timeout(4000) });
    llmAvailable = r.ok && ((await r.json()) as { llm: boolean }).llm;
  } catch {
    llmAvailable = false;
  }
  return llmAvailable;
}

/**
 * Ask the server-side LLM to extract fields. Returns null when offline, not
 * configured, slow, or failed — the caller then relies on the local parser.
 */
export async function llmExtract(transcript: string, patients: Patient[], lang = "hi-IN"): Promise<Extraction | null> {
  if (!navigator.onLine || llmAvailable === false) return null;
  try {
    const r = await fetch("/api/extract", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transcript,
        lang,
        patients: patients.map((p) => ({ name: p.roman, type: p.type })),
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) {
      if (r.status === 503) llmAvailable = false;
      return null;
    }
    return ((await r.json()) as { fields: Extraction }).fields;
  } catch {
    return null;
  }
}

/**
 * Combine both readings. The LLM is better at messy phrasing; the local parser
 * is deterministic on numbers. Where both found a number and they disagree, the
 * local value is kept, since every number is read back before saving anyway.
 */
export function mergeExtractions(local: Extraction, llm: Extraction | null): Extraction {
  if (!llm) return local;
  const pick = <T,>(a: T | null, b: T | null) => (a !== null && a !== undefined ? a : b ?? null);
  return {
    patientName: pick(llm.patientName, local.patientName),
    visitType: pick(llm.visitType, local.visitType),
    pregnancyMonth: pick(local.pregnancyMonth, llm.pregnancyMonth),
    bpSystolic: pick(local.bpSystolic, llm.bpSystolic),
    bpDiastolic: pick(local.bpDiastolic, llm.bpDiastolic),
    weightKg: pick(local.weightKg, llm.weightKg),
    symptoms: [...new Set([...local.symptoms, ...llm.symptoms])],
    medicines: llm.medicines.length ? llm.medicines.map((m) => {
      const l = local.medicines.find((x) => x.name === m.name);
      return { ...m, missedDays: l?.missedDays ?? m.missedDays ?? null };
    }) : local.medicines,
    nextAction: pick(llm.nextAction, local.nextAction),
  };
}
