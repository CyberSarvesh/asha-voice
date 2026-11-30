import type { LangCode } from "./lang";
import { lexicon } from "./parser";
import { nameScore, prepare, skeleton } from "./normalize";

/**
 * Marks the words in a transcript that carry clinical data (numbers, BP,
 * symptoms, medicines, units, names) so the UI can show what was understood.
 * Uses the same vocabulary as the parser for the active language, so what is
 * highlighted is what the offline parser can actually read. Display only.
 */
const STOP = new Set(["ki", "ka", "ke", "me", "men", "se", "nahi", "kam", "the", "sir", "sar", "a", "of", "in", "for"]);

interface Keys {
  words: Set<string>;
  long: string[]; // ≥4 chars, also matched as prefixes ("இரும்புச்சத்து" ← "இரும்பு")
  units: RegExp;
}
const cache = new Map<LangCode, Keys>();

function keys(lang: LangCode): Keys {
  const hit = cache.get(lang);
  if (hit) return hit;
  const L = lexicon(lang);
  const phrases = [
    ...Object.values(L.symptoms).flat(),
    ...Object.values(L.medicines).flat(),
    ...Object.values(L.typeWords).flat(),
    ...L.genericMed,
    ...L.missed,
  ];
  const words = new Set(
    phrases.flatMap((p) => skeleton(p).split(" ")).filter((w) => w.length > 1 && !STOP.has(w) && !L.negation.has(w)),
  );
  const { sep, bpWord, kilo, gram, weightWord, months, days } = L.re;
  const k: Keys = {
    words,
    long: [...words].filter((w) => w.length >= 4),
    units: new RegExp(`^(?:${[sep, bpWord, kilo, gram, weightWord, months, days].join("|")})[a-z]*$`),
  };
  cache.set(lang, k);
  return k;
}

export interface Token {
  text: string;
  hit: boolean;
}

export function tokenize(text: string, names: string[] = [], lang: LangCode = "hi"): Token[] {
  const K = keys(lang);
  const nameKeys = names.map((n) => skeleton(n)).filter((n) => n.length >= 3);
  // Keep whitespace and punctuation as their own (never highlighted) tokens.
  return text.split(/(\s+|[,.।?!;:"“”]+)/).filter(Boolean).map((t) => {
    const sk = skeleton(t);
    if (!sk || /^[\s,.।?!;:"“”]+$/.test(t)) return { text: t, hit: false };
    const hit =
      /\d/.test(prepare(t, lang)) || // digits, or a number word in any supported language
      K.words.has(sk) ||
      K.long.some((w) => sk.startsWith(w)) ||
      K.units.test(sk) ||
      nameKeys.some((n) => nameScore(sk, n) >= 0.85);
    return { text: t, hit };
  });
}
