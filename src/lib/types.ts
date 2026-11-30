export type VisitType = "pregnancy" | "newborn" | "tb" | "elderly";

export type SymptomKey =
  | "swelling"
  | "headache"
  | "blurred_vision"
  | "dizziness"
  | "fever"
  | "cough"
  | "vomiting"
  | "bleeding"
  | "weakness"
  | "stomach_pain"
  | "breathlessness"
  | "not_feeding";

export type MedicineKey =
  | "iron"
  | "calcium"
  | "folic_acid"
  | "tb_medicine"
  | "bp_medicine"
  | "paracetamol"
  | "ors"
  | "vaccine"
  | "other";

export interface MedicineEntry {
  name: MedicineKey;
  status: "taken" | "missed";
  /** Days missed, when she says e.g. "teen din se dawai nahi li". */
  missedDays?: number | null;
}

export interface Patient {
  id: string;
  name: string; // Devanagari display name
  roman: string; // romanised name used for matching
  type: VisitType;
  /** One-line task shown on today's list and spoken in the morning plan. */
  task: string;
  pregnancyMonth?: number;
  tbMonth?: number;
  tbTotalMonths?: number;
  ageDays?: number;
  ageYears?: number;
  motherName?: string;
  lastWeightKg?: number;
  lastBp?: { sys: number; dia: number };
  scheduledToday: boolean;
}

/** Fields captured for a visit. Every field is optional while drafting. */
export interface VisitFields {
  patientId: string | null;
  visitType: VisitType | null;
  pregnancyMonth: number | null;
  bpSystolic: number | null;
  bpDiastolic: number | null;
  weightKg: number | null;
  symptoms: SymptomKey[];
  medicines: MedicineEntry[];
  nextAction: string | null;
}

export type AlertLevel = "red" | "orange" | "green";

export interface DangerAlert {
  level: AlertLevel;
  title: string; // Hindi, shown big
  speech: string; // Hindi, spoken
  rule: string; // short English rule id for audit
  canNotifyAnm: boolean;
}

export interface Visit extends VisitFields {
  id: string;
  patientId: string;
  visitType: VisitType;
  createdAt: string; // ISO
  updatedAt: string;
  alert: DangerAlert;
  synced: boolean;
  source: "llm" | "local" | "demo";
  transcript: string[];
  anmNotifiedAt?: string | null;
}

export interface AnmNotification {
  id: string;
  visitId: string;
  patientName: string;
  message: string;
  at: string;
}

/** Result of one extraction pass (local or LLM). Patient is a name guess, resolved later. */
export interface Extraction {
  patientName: string | null;
  visitType: VisitType | null;
  pregnancyMonth: number | null;
  bpSystolic: number | null;
  bpDiastolic: number | null;
  weightKg: number | null;
  symptoms: SymptomKey[];
  medicines: MedicineEntry[];
  nextAction: string | null;
}

export const emptyFields = (): VisitFields => ({
  patientId: null,
  visitType: null,
  pregnancyMonth: null,
  bpSystolic: null,
  bpDiastolic: null,
  weightKg: null,
  symptoms: [],
  medicines: [],
  nextAction: null,
});
