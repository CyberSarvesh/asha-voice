import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { MedicineEntry, Patient, Visit } from "../lib/types";
import { hi, type Strings } from "./strings/hi";
import { en } from "./strings/en";
import { mr } from "./strings/mr";
import { bn } from "./strings/bn";
import { ta } from "./strings/ta";
import { te } from "./strings/te";
import { makeVoice } from "./voice";
import { voiceFor } from "../lib/speech";

/**
 * One language setting drives everything: screen text, speech recognition,
 * the offline parser's vocabulary (src/lib/lang), and what the app speaks
 * (src/i18n/voice).
 */
export const LOCALES = {
  hi: { label: "हिन्दी", english: "Hindi", short: "हि", bcp47: "hi-IN", font: null, devanagari: true },
  en: { label: "English", english: "English", short: "EN", bcp47: "en-IN", font: null, devanagari: false },
  mr: { label: "मराठी", english: "Marathi", short: "म", bcp47: "mr-IN", font: null, devanagari: true },
  bn: { label: "বাংলা", english: "Bengali", short: "বা", bcp47: "bn-IN", font: "Noto+Sans+Bengali", devanagari: false },
  ta: { label: "தமிழ்", english: "Tamil", short: "த", bcp47: "ta-IN", font: "Noto+Sans+Tamil", devanagari: false },
  te: { label: "తెలుగు", english: "Telugu", short: "తె", bcp47: "te-IN", font: "Noto+Sans+Telugu", devanagari: false },
} as const;

export type Locale = keyof typeof LOCALES;
export const LOCALE_IDS = Object.keys(LOCALES) as Locale[];

const CATALOGS: Record<Locale, Strings> = { hi, en, mr, bn, ta, te };
const STORAGE_KEY = "asha-locale";

/** Fill `{x}` placeholders. */
export const fill = (tpl: string, vars: Record<string, string | number> = {}) =>
  tpl.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));

function loadLocale(): Locale {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    if (v && v in LOCALES) return v as Locale;
  } catch { /* storage blocked */ }
  return "hi";
}

/** Load the script's web font only when that language is picked. */
function ensureFont(locale: Locale) {
  const family = LOCALES[locale].font;
  if (!family || document.getElementById(`font-${locale}`)) return;
  const link = document.createElement("link");
  link.id = `font-${locale}`;
  link.rel = "stylesheet";
  link.href = `https://fonts.googleapis.com/css2?family=${family}:wght@400;500;600;700&display=swap`;
  document.head.appendChild(link);
}

const titleCase = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);

/** The stored default next-steps are Hindi; map them back to keys for display. */
const NEXT_KEYS = Object.entries(hi.next) as [keyof Strings["next"], string][];

function build(locale: Locale, setLocale: (l: Locale) => void) {
  const s = CATALOGS[locale];
  const meta = LOCALES[locale];
  // Latin digits everywhere, so dates read the same as vitals (140/95) in every script.
  const bcp = `${meta.bcp47}-u-nu-latn`;

  const nameOf = (p: Patient) => {
    if (meta.devanagari) return p.type === "newborn" && p.motherName ? p.motherName : p.name.split(" (")[0];
    return p.roman.split(" ").map((w) => s.names[w] ?? titleCase(w)).join(" ");
  };

  const who = (p: Patient) => (p.type === "newborn" ? fill(s.name.baby, { mother: nameOf(p) }) : fill(s.name.honorific, { name: nameOf(p) }));
  const med = (m: MedicineEntry) => {
    const name = s.meds[m.name];
    if (m.status === "taken") return fill(s.med.taking, { med: name });
    return m.missedDays ? fill(s.med.stoppedDays, { med: name, n: m.missedDays }) : fill(s.med.stopped, { med: name });
  };
  const nextStep = (text: string | null) => {
    if (!text) return "—";
    const key = NEXT_KEYS.find(([, hiText]) => hiText === text)?.[0];
    return key ? s.next[key] : text; // free text she spoke stays as spoken
  };
  const longDate = (iso: string) => new Date(iso).toLocaleDateString(bcp, { day: "numeric", month: "long" });

  return {
    locale,
    setLocale,
    meta,
    s,
    fill,
    /** Everything the app speaks, in this language. */
    voice: makeVoice(locale, { who, med, nextStep, longDate, symptom: (k) => s.symptoms[k], task: (t) => s.task[t] }),
    /** True when this phone has a text-to-speech voice for the language. */
    hasVoice: (l: Locale) => Boolean(voiceFor(LOCALES[l].bcp47)),
    /** Patient name as written in this language's script. */
    pname: (p: Patient) => (p.type === "newborn" ? fill(s.name.baby, { mother: nameOf(p) }) : nameOf(p)),
    /** Respectful form used in headings ("सुनीता जी"). */
    who,
    fact: (p: Patient) => {
      if (p.type === "pregnancy") return fill(s.fact.months, { n: p.pregnancyMonth ?? "—" });
      if (p.type === "tb") return fill(s.fact.tb, { a: p.tbMonth ?? "—", b: p.tbTotalMonths ?? "—" });
      if (p.type === "newborn") return fill(s.fact.days, { n: p.ageDays ?? "—" });
      return fill(s.fact.years, { n: p.ageYears ?? "—" });
    },
    med,
    alertTitle: (v: Visit) => {
      const tpl = s.rule[v.alert.rule as keyof Strings["rule"]];
      if (!tpl) return v.alert.title;
      const n = v.medicines.find((m) => m.name === "tb_medicine")?.missedDays ?? "";
      return fill(tpl, { n });
    },
    nextStep,
    time: (iso: string) => new Date(iso).toLocaleTimeString(bcp, { hour: "numeric", minute: "2-digit" }),
    date: (iso: string) => new Date(iso).toLocaleDateString(bcp, { day: "numeric", month: "short" }),
    today: () => new Date().toLocaleDateString(bcp, { weekday: "long", day: "numeric", month: "long" }),
  };
}

export type I18n = ReturnType<typeof build>;

const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const [locale, setLocale] = useState<Locale>(loadLocale);

  useEffect(() => {
    document.documentElement.lang = locale;
    ensureFont(locale);
    try { localStorage.setItem(STORAGE_KEY, locale); } catch { /* storage blocked */ }
  }, [locale]);

  const value = useMemo(() => build(locale, setLocale), [locale]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n must be used inside <I18nProvider>");
  return v;
}
