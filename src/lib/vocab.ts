import type { MedicineKey, SymptomKey, VisitType } from "./types";

/** Hindi label + icon for each field value. Shown big on cards and read aloud. */
export const SYMPTOMS: Record<SymptomKey, { hi: string; icon: string; words: string[] }> = {
  swelling: { hi: "पैर में सूजन", icon: "🦶", words: ["sujan", "soojan", "sooj", "suj", "phulna", "phool", "phula", "fulna", "swelling", "sujana"] },
  headache: { hi: "सिर दर्द", icon: "🤕", words: ["sirdard", "sardard", "sir dard", "sar dard", "headache", "matha dard", "sir me dard", "sar me dard"] },
  blurred_vision: { hi: "धुंधला दिखना", icon: "👁️", words: ["dhundhla", "dhundla", "dhundh", "blur", "blurred", "dikhai kam", "kam dikh", "andhera"] },
  dizziness: { hi: "चक्कर", icon: "💫", words: ["chakkar", "chakar", "dizzy", "dizziness", "ghabrahat"] },
  fever: { hi: "बुखार", icon: "🌡️", words: ["bukhar", "bukhaar", "fever", "taap", "tap"] },
  cough: { hi: "खांसी", icon: "😷", words: ["khansi", "khaansi", "cough", "khasi"] },
  vomiting: { hi: "उल्टी", icon: "🤮", words: ["ulti", "ultee", "vomit", "vomiting", "kai"] },
  bleeding: { hi: "खून आना", icon: "🩸", words: ["khoon", "khun", "bleeding", "blood"] },
  weakness: { hi: "कमज़ोरी", icon: "😮‍💨", words: ["kamzori", "kamjori", "kamjoree", "weakness", "thakan"] },
  stomach_pain: { hi: "पेट दर्द", icon: "🤰", words: ["pet dard", "petdard", "pet me dard", "stomach pain"] },
  breathlessness: { hi: "सांस फूलना", icon: "🫁", words: ["saans", "sans", "breathless", "saas phool"] },
  not_feeding: { hi: "दूध नहीं पी रहा", icon: "🍼", words: ["doodh nahi", "dudh nahi", "feed nahi", "doodh kam", "dudh kam"] },
};

export const MEDICINES: Record<MedicineKey, { hi: string; words: string[] }> = {
  iron: { hi: "आयरन गोली", words: ["iron", "ayran", "aayran", "airan", "aayaran", "ifa", "loha"] },
  calcium: { hi: "कैल्शियम गोली", words: ["calcium", "kelshiyam", "kalsium", "kailsiyam"] },
  folic_acid: { hi: "फोलिक एसिड", words: ["folic", "folik"] },
  tb_medicine: { hi: "TB दवाई", words: ["tb ki dawai", "tb dawai", "tb ki goli", "dots", "tibi ki dawai"] },
  bp_medicine: { hi: "BP दवाई", words: ["bp ki dawai", "bp ki goli"] },
  paracetamol: { hi: "पैरासिटामोल", words: ["paracetamol", "crocin", "pcm"] },
  ors: { hi: "ORS घोल", words: ["ors", "o r s", "ghol"] },
  vaccine: { hi: "टीका", words: ["tika", "teeka", "vaccine", "injection", "sui"] },
  other: { hi: "दवाई", words: [] },
};

export const VISIT_TYPES: Record<VisitType, { hi: string; icon: string; register: string }> = {
  pregnancy: { hi: "गर्भावस्था", icon: "🤰", register: "गर्भवती रजिस्टर" },
  newborn: { hi: "नवजात शिशु", icon: "👶", register: "नवजात रजिस्टर" },
  tb: { hi: "TB इलाज", icon: "🫁", register: "TB रजिस्टर" },
  elderly: { hi: "बुज़ुर्ग", icon: "🧓", register: "दैनिक रजिस्टर" },
};

/** Hindi number words 0–12 for natural speech ("do mahine", "aath mahina"). */
export const HINDI_SMALL = [
  "शून्य", "एक", "दो", "तीन", "चार", "पाँच", "छह", "सात", "आठ", "नौ", "दस", "ग्यारह", "बारह",
];

export const hindiCount = (n: number): string =>
  Number.isInteger(n) && n >= 0 && n < HINDI_SMALL.length ? HINDI_SMALL[n] : String(n);
