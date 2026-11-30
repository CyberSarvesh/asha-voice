/**
 * Text normalisation for mixed Indian-language speech.
 *
 * Recognisers return a mix of native script ("सुनीता आठ महीना", "சுனிதா எட்டு மாதம்"),
 * Latin ("BP 140 by 95") and digits. Everything is converted to one loose
 * romanised form so the parser can work on a single representation.
 */
import { getPack, type LangCode } from "./lang";

// ---------- Devanagari → Roman ----------

const VOWELS: Record<string, string> = {
  "अ": "a", "आ": "aa", "इ": "i", "ई": "ee", "उ": "u", "ऊ": "oo", "ऋ": "ri",
  "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o",
  "ऎ": "e", "ऒ": "o", // short e/o (Tamil, Telugu)
};
const MATRAS: Record<string, string> = {
  "ा": "aa", "ि": "i", "ी": "ee", "ु": "u", "ू": "oo", "ृ": "ri",
  "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e",
  "ॆ": "e", "ॊ": "o", // short e/o signs (Tamil, Telugu)
};
const CONSONANTS: Record<string, string> = {
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n",
  "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n",
  "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
  "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "ph", "ब": "b", "भ": "bh", "म": "m",
  "य": "y", "र": "r", "ल": "l", "व": "v", "श": "sh", "ष": "sh", "स": "s", "ह": "h",
  "ळ": "l", "ऴ": "zh", "ऱ": "r", "ऩ": "n", // Marathi ळ; Tamil ழ ற ன; Telugu ఱ ళ
  "क़": "k", "ख़": "kh", "ग़": "g", "ज़": "z", "ड़": "r", "ढ़": "rh", "फ़": "f", "य़": "y",
};
const NUKTA = "़";
const HALANT = "्";
const ANUSVARA = new Set(["ं", "ँ"]);
const DEV_DIGITS = "०१२३४५६७८९";

/**
 * The Brahmi-derived scripts share one layout in Unicode (each is a 128-char
 * block in the same order), so Bengali, Gurmukhi, Gujarati, Odia, Tamil,
 * Telugu, Kannada and Malayalam map onto Devanagari by a fixed offset.
 */
const INDIC_FIRST = 0x0980;
const INDIC_LAST = 0x0d7f;
const IGNORE = new Set(["ॕ", "ॖ", "ॗ"]); // vowel length marks (Telugu, Tamil ௗ, Bengali ৗ)
function toDevanagari(input: string): string {
  let out = "";
  for (const ch of input) {
    const cp = ch.codePointAt(0)!;
    if (cp === 0x0b9a) {
      out += "स"; // Tamil ச is "s" at word start ("சுனிதா" = Sunita), not "ch"
    } else if (cp >= INDIC_FIRST && cp <= INDIC_LAST) {
      const dev = String.fromCodePoint(0x0900 + (cp % 0x80));
      if (!IGNORE.has(dev)) out += dev;
    } else out += ch;
  }
  return out;
}

/** Dravidian scripts (Tamil, Telugu, Kannada, Malayalam) keep a word-final vowel: "సునీత" = suneeta. */
const KEEPS_FINAL_VOWEL = /[஀-ൿ]/;

export function transliterate(input: string): string {
  const keepFinal = KEEPS_FINAL_VOWEL.test(input);
  // Bring every Indic script into Devanagari, then fold nukta forms into precomposed keys.
  const s = toDevanagari(input.normalize("NFC")).normalize("NFC");
  let out = "";
  for (let i = 0; i < s.length; i++) {
    let ch = s[i];
    if (s[i + 1] === NUKTA && CONSONANTS[ch + NUKTA]) {
      ch = ch + NUKTA;
      i++;
    }
    const d = DEV_DIGITS.indexOf(ch);
    if (d >= 0) {
      out += String(d);
    } else if (CONSONANTS[ch] !== undefined) {
      out += CONSONANTS[ch];
      const next = s[i + 1];
      if (next === HALANT) {
        i++;
      } else if (next !== undefined && MATRAS[next] !== undefined) {
        out += MATRAS[next];
        i++;
      } else {
        // Inherent schwa — kept inside a word, dropped at word end in Hindi ("सूजन" → "soojan").
        if ((next !== undefined && /[ऀ-ॿ]/.test(next)) || keepFinal) out += "a";
      }
    } else if (VOWELS[ch] !== undefined) {
      out += VOWELS[ch];
    } else if (ANUSVARA.has(ch)) {
      out += "n";
    } else if (ch === "ः") {
      out += "h";
    } else if (ch === "ॎ") {
      out += "t"; // Bengali khanda ta (ৎ)
    } else if (ch === "।" || ch === "॥") {
      out += ".";
    } else if (MATRAS[ch] !== undefined) {
      out += MATRAS[ch];
    } else {
      out += ch;
    }
  }
  return out;
}

/** Lowercase, transliterate, and separate digits from words ("140/95" → "140 / 95"). */
export function normalizeText(input: string): string {
  return transliterate(input)
    .toLowerCase()
    .replace(/[,;!?।"“”'‘’]/g, " ")
    .replace(/(\d)\s*\/\s*(\d)/g, "$1 by $2")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * A loose phonetic "skeleton" so accent spellings collapse together:
 * "suneeta" / "sunita" / "sooneeta" → "sunita"; "tibi" → "tibi"; "soojan" → "sujan".
 */
export function skeleton(word: string): string {
  return normalizeText(word)
    .replace(/ee|ii/g, "i")
    .replace(/oo|uu/g, "u")
    .replace(/aa/g, "a")
    .replace(/w/g, "v")
    .replace(/z/g, "j")
    .replace(/ph/g, "f")
    .replace(/q/g, "k")
    .replace(/([bcdgjkpt])h/g, "$1")
    .replace(/([a-z])\1+/g, "$1") // letters only — "300" must stay "300"
    .replace(/[^a-z0-9 .]/g, "");
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const dp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}

/**
 * Compare a spoken word with a patient's name (both skeletons). Bengali and
 * Odia have no separate "v" (কবিতা reads "kabita"), so v/b are folded; and a
 * name with a case ending still counts ("रमेशने", "கவிதாவின்", "কবিতার").
 */
export function nameScore(word: string, name: string): number {
  const a = word.replace(/v/g, "b");
  const b = name.replace(/v/g, "b");
  if (b.length >= 4 && a.startsWith(b)) return 0.95;
  return similarity(a, b);
}

/** 0..1 similarity on skeletons. */
export function similarity(a: string, b: string): number {
  if (!a || !b) return 0;
  const d = levenshtein(a, b);
  return 1 - d / Math.max(a.length, b.length);
}

/**
 * One word against one phrase word (both skeletons). Short words (≤3 chars)
 * must match exactly to avoid "do" ≈ "to". Longer ones match fuzzily, or as a
 * prefix — Marathi, Bengali, Tamil and Telugu attach case endings to words
 * ("रमेशने", "நாளாக", "రోజులుగా").
 */
function wordMatches(a: string | undefined, b: string, threshold: number): boolean {
  if (!a) return false;
  if (b.length <= 3) return a === b;
  return similarity(a, b) >= threshold || (b.length >= 4 && a.startsWith(b));
}

/** True when any phrase in `phrases` appears (fuzzily, per word) in `text`. */
export function containsPhrase(text: string, phrase: string, threshold = 0.8): boolean {
  const t = skeleton(text).split(" ");
  const p = skeleton(phrase).split(" ");
  outer: for (let i = 0; i + p.length <= t.length; i++) {
    for (let j = 0; j < p.length; j++) {
      const a = t[i + j];
      const b = p[j];
      if (!wordMatches(a, b, threshold)) continue outer;
    }
    return true;
  }
  return false;
}

/** Index of the first word where `phrase` matches, or -1. */
export function findPhrase(words: string[], phrase: string, threshold = 0.8): number {
  const p = skeleton(phrase).split(" ");
  outer: for (let i = 0; i + p.length <= words.length; i++) {
    for (let j = 0; j < p.length; j++) {
      if (!wordMatches(skeleton(words[i + j]), p[j], threshold)) continue outer;
    }
    return i;
  }
  return -1;
}

// ---------- Number words → digits ----------

const HINDI_NUM_LIST: [number, string[]][] = [
  [0, ["shunya", "zero"]], [1, ["ek"]], [2, ["do"]], [3, ["teen", "tin"]], [4, ["char", "chaar"]],
  [5, ["panch", "paanch"]], [6, ["chhah", "chhe", "chah", "chhai"]], [7, ["saat", "sat"]], [8, ["aath", "ath"]],
  [9, ["nau"]], [10, ["das"]], [11, ["gyarah", "gyaarah", "gyara"]], [12, ["barah", "baarah", "bara"]],
  [13, ["terah", "tera"]], [14, ["chaudah", "chauda"]], [15, ["pandrah", "pandra"]], [16, ["solah", "sola"]],
  [17, ["satrah", "satra"]], [18, ["atharah", "athara"]], [19, ["unnis", "unnees"]], [20, ["bees", "bis"]],
  [21, ["ikkis", "ikkees"]], [22, ["bais", "baais"]], [23, ["teis", "teyis"]], [24, ["chaubis", "chaubees"]],
  [25, ["pachchis", "pachees", "pachis"]], [26, ["chhabbis", "chhabbees"]], [27, ["sattais", "sattaees"]],
  [28, ["atthais", "athaees"]], [29, ["untis", "unatees"]], [30, ["tees", "tis"]], [31, ["ikattis", "ikatees"]],
  [32, ["battis", "battees"]], [33, ["taintis", "taintees", "tetis"]], [34, ["chautis", "chauntees"]],
  [35, ["paintis", "paintees"]], [36, ["chhattis", "chhattees"]], [37, ["saintis", "saintees"]],
  [38, ["artis", "adtees", "artees"]], [39, ["untalis", "untaalees"]], [40, ["chalis", "chaalis", "chaalees"]],
  [41, ["iktalis", "iktaalees"]], [42, ["bayalis", "bayaalees"]], [43, ["taintalis", "taintaalees"]],
  [44, ["chavalis", "chauvaalees"]], [45, ["paintalis", "paintaalees"]], [46, ["chhiyalis", "chhiyaalees"]],
  [47, ["saintalis", "saintaalees"]], [48, ["artalis", "adtaalees"]], [49, ["unchas", "unchaas"]],
  [50, ["pachas", "pachaas"]], [51, ["ikyavan", "ikyaavan"]], [52, ["bavan", "baavan"]], [53, ["tirpan", "tirepan"]],
  [54, ["chauvan", "chauvan"]], [55, ["pachpan"]], [56, ["chhappan"]], [57, ["sattavan", "sattaavan"]],
  [58, ["atthavan", "atthaavan"]], [59, ["unsath", "unsaath"]], [60, ["saath"]], [61, ["iksath", "iksaath"]],
  [62, ["basath", "baasath"]], [63, ["tirsath", "tiresath"]], [64, ["chaunsath"]], [65, ["painsath"]],
  [66, ["chhiyasath", "chhiyaasath"]], [67, ["sadsath", "sarsath"]], [68, ["adsath", "arsath"]],
  [69, ["unhattar"]], [70, ["sattar"]], [71, ["ikhattar"]], [72, ["bahattar"]], [73, ["tihattar"]],
  [74, ["chauhattar"]], [75, ["pachhattar"]], [76, ["chhihattar"]], [77, ["satattar", "sathattar"]],
  [78, ["athattar"]], [79, ["unasi", "unyaasi"]], [80, ["assi", "assee"]], [81, ["ikyasi", "ikyaasi"]],
  [82, ["bayasi", "bayaasi"]], [83, ["tirasi", "tiraasi"]], [84, ["chaurasi", "chauraasi"]],
  [85, ["pachasi", "pachaasi"]], [86, ["chhiyasi", "chhiyaasi"]], [87, ["sattasi", "sattaasi"]],
  [88, ["athasi", "athaasi"]], [89, ["navasi", "nawasi", "navaasi"]], [90, ["nabbe", "nabbay"]],
  [91, ["ikyanve", "ikyaanave"]], [92, ["banve", "baanave"]], [93, ["tiranve", "tiraanave"]],
  [94, ["chauranve", "chauraanave"]], [95, ["pachanve", "pachaanave", "pachaanve", "pachchanve"]],
  [96, ["chhiyanve", "chhiyaanave"]], [97, ["sattanve", "sattaanave"]], [98, ["atthanve", "atthaanave"]],
  [99, ["ninyanve", "ninyaanave"]],
];

const EN_UNITS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
};
const EN_TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};

/**
 * Lighter key than `skeleton` for number words: folds long vowels and doubled
 * letters but keeps aspirates, so "saat" (7) ≠ "saath" (60) and "aath" (8) ≠ "at".
 */
function numKey(w: string): string {
  return w
    .toLowerCase()
    .replace(/ee|ii/g, "i")
    .replace(/oo|uu/g, "u")
    .replace(/aa/g, "a")
    .replace(/w/g, "v")
    .replace(/(.)\1+/g, "$1");
}

const HINDI_WORD_TO_NUM = new Map<string, number>();
for (const [n, words] of HINDI_NUM_LIST) for (const w of words) HINDI_WORD_TO_NUM.set(numKey(w), n);
// "do" collides with English "do" — acceptable here: ASHAs say "do" for two.

const HUNDRED = new Set(["sau", "sao", "hundred"]);

function wordValue(w: string): number | null {
  if (/^\d+(\.\d+)?$/.test(w)) return parseFloat(w);
  if (EN_UNITS[w] !== undefined) return EN_UNITS[w];
  if (EN_TENS[w] !== undefined) return EN_TENS[w];
  const h = HINDI_WORD_TO_NUM.get(numKey(w));
  if (h !== undefined) return h;
  return null;
}

/**
 * Convert number words to digits inside a normalised sentence:
 *   "ek sau chaalis by pachaanve" → "140 by 95"
 *   "one forty by ninety five"   → "140 by 95"
 *   "dhai kilo"                  → "2.5 kilo"
 *   "do kilo teen sau gram"      → "2 kilo 300 gram" (weight parser combines)
 */
export function wordsToDigits(text: string): string {
  const words = text.split(" ");
  const out: string[] = [];
  let i = 0;
  while (i < words.length) {
    const w = words[i];
    // Fractions used for weight: dedh = 1.5, dhai = 2.5, saadhe X = X.5, sava X = X.25, paune X = X-0.25
    const sk = skeleton(w);
    if (sk === "ded" || sk === "dedh") { out.push("1.5"); i++; continue; }
    if (sk === "dai" || sk === "dhai" || sk === "adhai") { out.push("2.5"); i++; continue; }
    if ((sk === "sade" || sk === "sadhe") && i + 1 < words.length) {
      const v = wordValue(words[i + 1]);
      if (v !== null) { out.push(String(v + 0.5)); i += 2; continue; }
    }
    if (sk === "sava" && i + 1 < words.length) {
      const v = wordValue(words[i + 1]);
      if (v !== null) { out.push(String(v + 0.25)); i += 2; continue; }
    }
    if (sk === "paune" && i + 1 < words.length) {
      const v = wordValue(words[i + 1]);
      if (v !== null) { out.push(String(v - 0.25)); i += 2; continue; }
    }

    const v = wordValue(w);
    if (v === null) {
      // bare "sau" = 100
      if (HUNDRED.has(sk)) { out.push("100"); i++; continue; }
      out.push(w);
      i++;
      continue;
    }

    let total = v;
    let j = i + 1;
    // X sau Y  → X*100 + Y
    if (j < words.length && HUNDRED.has(skeleton(words[j])) && v < 10) {
      total = v * 100;
      j++;
      if (j < words.length) {
        const rest = wordValue(words[j]);
        if (rest !== null && rest < 100) {
          total += rest;
          j++;
          // "ek sau ninety five"
          if (rest >= 20 && rest % 10 === 0 && j < words.length) {
            const u = wordValue(words[j]);
            if (u !== null && u < 10) { total += u; j++; }
          }
        }
      }
    } else if (EN_TENS[w] !== undefined && j < words.length) {
      // "ninety five"
      const u = wordValue(words[j]);
      if (u !== null && u >= 1 && u < 10 && /^[a-z]+$/.test(words[j])) { total += u; j++; }
    } else if (/^[a-z]+$/.test(w) && v < 10 && j < words.length && /^[a-z]+$/.test(words[j])) {
      // English "one forty" / "one ten" → 140 / 110 (BP-style)
      const nxt = words[j];
      if (EN_UNITS[w] !== undefined && (EN_TENS[nxt] !== undefined || (EN_UNITS[nxt] ?? 0) >= 10)) {
        total = v * 100 + (EN_TENS[nxt] ?? EN_UNITS[nxt]);
        j++;
        if (EN_TENS[nxt] !== undefined && j < words.length && (EN_UNITS[words[j]] ?? 99) < 10) {
          total += EN_UNITS[words[j]];
          j++;
        }
      }
    }
    // "point" decimals: "do point paanch" → 2.5
    if (j + 1 < words.length && (words[j] === "point" || words[j] === "dashamlav")) {
      const d = wordValue(words[j + 1]);
      if (d !== null && d < 10) { total = parseFloat(`${total}.${d}`); j += 2; }
    }
    out.push(String(total));
    i = j;
  }
  return out.join(" ");
}

// ---------- Language-pack number words ----------

const numberTables = new Map<LangCode, Map<string, number>>();
function numberTable(lang: LangCode): Map<string, number> | null {
  const pack = getPack(lang);
  if (!pack?.numbers) return null;
  let t = numberTables.get(lang);
  if (!t) {
    t = new Map();
    for (const [n, words] of pack.numbers) for (const w of words) t.set(numKey(normalizeText(w)), n);
    numberTables.set(lang, t);
  }
  return t;
}

/**
 * Replace a language's number words with digits, adding place values the way
 * they are spoken: "நூற்று நாற்பது" → 100 40 → 140; "తొంభై ఐదు" → 90 5 → 95;
 * "दोन शंभर" style multipliers → 200. Runs before the Hindi/English pass.
 */
export function packNumbersToDigits(text: string, lang: LangCode): string {
  const table = numberTable(lang);
  if (!table) return text;
  const out: string[] = [];
  let acc: number | null = null;
  const flush = () => {
    if (acc !== null) out.push(String(acc));
    acc = null;
  };
  for (const w of text.split(" ")) {
    const v = table.get(numKey(w));
    if (v === undefined) {
      flush();
      out.push(w);
    } else if (acc === null) {
      acc = v;
    } else if (v === 100 && acc < 10) {
      acc *= 100;
    } else if ((acc % 100 === 0 && v < 100) || (acc % 10 === 0 && v < 10)) {
      acc += v;
    } else {
      flush();
      acc = v;
    }
  }
  flush();
  return out.join(" ");
}

/** Full pipeline used by the parser. */
export function prepare(input: string, lang: LangCode = "hi"): string {
  return wordsToDigits(packNumbersToDigits(normalizeText(input), lang));
}
