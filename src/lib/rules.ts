import type { DangerAlert, VisitFields } from "./types";

/**
 * Fixed danger rules from the brief. These deliberately do NOT use the LLM:
 * the model only helps transcribe/extract; the decision is deterministic.
 */
export function checkDanger(v: VisitFields): DangerAlert {
  const highBp = (v.bpSystolic ?? 0) >= 140 || (v.bpDiastolic ?? 0) >= 90;
  const preeclampsiaSigns = v.symptoms.filter((s) =>
    s === "swelling" || s === "headache" || s === "blurred_vision",
  );

  if (v.visitType === "pregnancy" && highBp && preeclampsiaSigns.length > 0) {
    return {
      level: "red",
      title: "खतरा: आज ही PHC रेफर करें",
      speech: "खतरा! आज ही PHC रेफर करें।",
      rule: "pregnancy_bp_ge_140_90_with_swelling_headache_or_blurred_vision",
      canNotifyAnm: true,
    };
  }

  if (v.visitType === "newborn" && v.weightKg !== null && v.weightKg < 2.5) {
    return {
      level: "red",
      title: "खतरा: बच्चे का वज़न 2.5 किलो से कम",
      speech: "खतरा! बच्चे का वज़न ढाई किलो से कम है। आज ही PHC रेफर करें।",
      rule: "newborn_weight_lt_2_5kg",
      canNotifyAnm: true,
    };
  }

  if (highBp) {
    return {
      level: "orange",
      title: "BP ज़्यादा है, दो दिन में दोबारा चेक करें",
      speech: "BP ज़्यादा है, दो दिन में दोबारा चेक करें।",
      rule: "bp_ge_140_90_without_danger_symptoms",
      canNotifyAnm: false,
    };
  }

  const tbMissed = v.medicines.find((m) => m.name === "tb_medicine" && m.status === "missed");
  if (tbMissed && (tbMissed.missedDays ?? 0) >= 3) {
    return {
      level: "orange",
      title: `TB दवाई ${tbMissed.missedDays} दिन से छूटी है`,
      speech: `TB की दवाई ${tbMissed.missedDays} दिन से छूटी है। आज ही दवाई शुरू करवाएं और ANM को बताएं।`,
      rule: "tb_medicine_missed_ge_3_days",
      canNotifyAnm: true,
    };
  }

  return {
    level: "green",
    title: "सब ठीक है",
    speech: "सब ठीक है।",
    rule: "none",
    canNotifyAnm: false,
  };
}

/** BP values outside this range are almost certainly mishearings — confirm before saving. */
export const bpIsImpossible = (sys: number | null, dia: number | null) =>
  [sys, dia].some((x) => x !== null && (x > 250 || x < 60)) ||
  (sys !== null && dia !== null && dia >= sys);

export const weightIsImpossible = (kg: number | null) => kg !== null && (kg < 0.5 || kg > 8);
