import type { AppData } from "./store";
import type { AlertLevel, Patient, Visit } from "./types";
import { isToday } from "./format";

/** Derived views of the stored data. Pure functions, shared by the hook and the UI. */

export interface RoundStop {
  patient: Patient;
  /** Today's visit for this patient, newest first, or null if not visited yet. */
  visit: Visit | null;
}

/** Today's scheduled visits in route order, each with its result (if done). */
export function todayRound(d: AppData): RoundStop[] {
  const today = d.visits.filter((v) => isToday(v.createdAt));
  return d.patients
    .filter((p) => p.scheduledToday)
    .map((patient) => ({ patient, visit: today.find((v) => v.patientId === patient.id) ?? null }));
}

export const LEVEL_ORDER: Record<AlertLevel, number> = { red: 0, orange: 1, green: 2 };

export function alertCounts(visits: Visit[]): Record<AlertLevel, number> {
  const c: Record<AlertLevel, number> = { red: 0, orange: 0, green: 0 };
  for (const v of visits) c[v.alert.level]++;
  return c;
}

export const newestFirst = (a: Visit, b: Visit) => b.createdAt.localeCompare(a.createdAt);
export const unsyncedCount = (d: AppData) => d.visits.filter((v) => !v.synced).length;
export const needsAttention = (d: AppData) => d.visits.filter((v) => v.alert.level !== "green").length;
