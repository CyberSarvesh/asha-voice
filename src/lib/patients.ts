import type { Patient } from "./types";
import { nameScore, similarity, skeleton } from "./normalize";

/**
 * Seeded village list. The first three are today's visits from the brief.
 * Sunita Yadav and Rekha exist so the "Kaun si Sunita?" and accent-matching
 * flows have something real to disambiguate against.
 */
export const SEED_PATIENTS: Patient[] = [
  {
    id: "p-sunita",
    name: "सुनीता",
    roman: "sunita",
    type: "pregnancy",
    task: "सुनीता जी का BP चेक",
    pregnancyMonth: 8,
    scheduledToday: true,
  },
  {
    id: "p-ramesh",
    name: "रमेश",
    roman: "ramesh",
    type: "tb",
    task: "रमेश जी की TB दवाई",
    tbMonth: 4,
    tbTotalMonths: 6,
    scheduledToday: true,
  },
  {
    id: "p-kavita-baby",
    name: "कविता जी का बच्चा",
    roman: "kavita",
    type: "newborn",
    task: "कविता जी के बच्चे का वज़न",
    ageDays: 10,
    motherName: "कविता",
    scheduledToday: true,
  },
  {
    id: "p-sunita-yadav",
    name: "सुनीता यादव (बुज़ुर्ग)",
    roman: "sunita yadav",
    type: "elderly",
    task: "सुनीता यादव जी का BP",
    ageYears: 64,
    scheduledToday: false,
  },
  {
    id: "p-rekha",
    name: "रेखा",
    roman: "rekha",
    type: "pregnancy",
    task: "रेखा जी का चेकअप",
    pregnancyMonth: 5,
    scheduledToday: false,
  },
];

export type PatientMatch =
  | { kind: "exact"; patient: Patient }
  | { kind: "ambiguous"; candidates: Patient[]; spoken: string } // "Kaun si Sunita?"
  | { kind: "unsure"; candidates: Patient[]; spoken: string } // "Kya aapne yeh kaha?"
  | { kind: "none"; candidates: Patient[]; spoken: string };

const firstName = (p: Patient) => p.roman.split(" ")[0];

/**
 * Match a spoken name (any accent spelling: "Suneeta", "सुनीता", "Kavita ka baccha")
 * against the patient list. `hint` breaks ties using what else she said, e.g.
 * a pregnancy month points to the pregnant Sunita, not the elderly one.
 */
export function matchPatient(
  spokenName: string,
  patients: Patient[],
  hint?: { visitType?: string | null; fullText?: string },
): PatientMatch {
  const spoken = skeleton(spokenName);
  const scored = patients
    .map((p) => {
      const parts = skeleton(p.roman).split(" ");
      // Score against the first name and the full name; take the better one.
      const s = Math.max(
        nameScore(spoken, skeleton(firstName(p))),
        similarity(spoken, parts.join(" ")),
        ...spoken.split(" ").map((w) => nameScore(w, parts[0])),
      );
      // A matching surname in the utterance is a strong signal.
      const surnameBonus =
        parts.length > 1 && hint?.fullText && skeleton(hint.fullText).includes(parts[1]) ? 0.2 : 0;
      return { p, s: s + surnameBonus };
    })
    .sort((a, b) => b.s - a.s);

  const best = scored[0];
  if (!best || best.s < 0.5) {
    return { kind: "none", candidates: scored.slice(0, 3).map((x) => x.p), spoken: spokenName };
  }

  // Several patients share the same first name → use context, else ask.
  const tied = scored.filter((x) => x.s >= best.s - 0.05);
  if (tied.length > 1) {
    const byType = hint?.visitType ? tied.filter((x) => x.p.type === hint.visitType) : [];
    if (byType.length === 1) return { kind: "exact", patient: byType[0].p };
    const today = tied.filter((x) => x.p.scheduledToday);
    if (!hint?.visitType && today.length === 1 && tied.length - today.length >= 1) {
      // Still ambiguous without context — ask, but list today's patient first.
      return {
        kind: "ambiguous",
        candidates: [today[0].p, ...tied.filter((x) => x !== today[0]).map((x) => x.p)].slice(0, 3),
        spoken: spokenName,
      };
    }
    return { kind: "ambiguous", candidates: tied.slice(0, 3).map((x) => x.p), spoken: spokenName };
  }

  if (best.s >= 0.75) return { kind: "exact", patient: best.p };
  return { kind: "unsure", candidates: scored.slice(0, 2).map((x) => x.p), spoken: spokenName };
}
