import type { AnmNotification, Patient, Visit } from "./types";
import { SEED_PATIENTS } from "./patients";

/** Everything lives on the phone first (localStorage); the server is a mirror. */
export interface AppData {
  patients: Patient[];
  visits: Visit[];
  anmLog: AnmNotification[];
}

const KEY = "asha-awaaz-v1";

export function loadData(): AppData {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw) as AppData;
      if (Array.isArray(d.patients) && Array.isArray(d.visits)) return { ...d, anmLog: d.anmLog ?? [] };
    }
  } catch {
    /* corrupted or blocked storage — start fresh */
  }
  return { patients: structuredClone(SEED_PATIENTS), visits: [], anmLog: [] };
}

export function saveData(d: AppData) {
  try {
    localStorage.setItem(KEY, JSON.stringify(d));
  } catch {
    /* storage full/blocked: keep working in memory */
  }
}

export function resetData(): AppData {
  const d = { patients: structuredClone(SEED_PATIENTS), visits: [], anmLog: [] };
  saveData(d);
  return d;
}

/** Push unsynced visits + ANM alerts to the (mock) server. Returns ids that synced. */
export async function syncVisits(visits: Visit[], anmLog: AnmNotification[]): Promise<string[]> {
  const pending = visits.filter((v) => !v.synced);
  if (pending.length === 0 || !navigator.onLine) return [];
  try {
    const res = await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ visits: pending, anmLog }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const body = (await res.json()) as { synced: string[] };
    return body.synced ?? [];
  } catch {
    return [];
  }
}

export const newId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
