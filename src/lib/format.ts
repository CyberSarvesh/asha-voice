/** Display formatting shared by every screen (Hindi locale). */

export const fmtTime = (iso: string) =>
  new Date(iso).toLocaleTimeString("hi-IN", { hour: "numeric", minute: "2-digit" });

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("hi-IN", { day: "numeric", month: "short" });

export const fmtToday = () =>
  new Date().toLocaleDateString("hi-IN", { weekday: "long", day: "numeric", month: "long" });

export const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

export const kg = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n} kg`);
