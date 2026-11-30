import assert from "node:assert/strict";
import { detectIntent, detectOrdinal, parseFields } from "../src/lib/parser";
import { matchPatient, SEED_PATIENTS } from "../src/lib/patients";
import type { LangCode } from "../src/lib/lang";

/**
 * The same visit, said the way an ASHA would say it in each language
 * (native script, as the recogniser for that language returns it).
 */
interface Case {
  plan: string;
  visit: string; // Sunita: 8 months, BP 140/95, swelling, iron stopped
  correction: string; // BP 130/95 only
  yes: string;
  no: string;
  tb: string; // Ramesh missed TB medicine for 3 days
  baby: string; // Kavita's baby, 2.3 kg
  question: string; // when does Ramesh's TB medicine end?
  editLast: string;
  second: string; // "the second one"
}

const CASES: Record<Exclude<LangCode, "hi">, Case> = {
  en: {
    plan: "What's today's work",
    visit: "Sunita, eight months, BP 140 by 95, swelling in feet, stopped iron tablets",
    correction: "BP 130 by 95",
    yes: "Yes",
    no: "No",
    tb: "Ramesh has not taken TB medicine for 3 days",
    baby: "Kavita's baby, weight 2.3 kg",
    question: "When does Ramesh's TB medicine end?",
    editLast: "Change last visit",
    second: "the second one",
  },
  mr: {
    plan: "आजचे काम सांगा",
    visit: "सुनीता, आठ महिने, BP 140 बाय 95, पायांवर सूज, आयर्न गोळी बंद केली",
    correction: "BP 130 बाय 95",
    yes: "हो",
    no: "नाही",
    tb: "रमेशने तीन दिवसांपासून TB औषध घेतले नाही",
    baby: "कविताचे बाळ, वजन 2.3 किलो",
    question: "रमेशचे TB औषध कधीपर्यंत आहे?",
    editLast: "मागची भेट बदला",
    second: "दुसरी",
  },
  bn: {
    plan: "আজকের কাজ বলো",
    visit: "সুনীতা, আট মাস, BP 140 বাই 95, পায়ে ফোলা, আয়রন ট্যাবলেট বন্ধ করে দিয়েছে",
    correction: "BP 130 বাই 95",
    yes: "হ্যাঁ",
    no: "না",
    tb: "রমেশ তিন দিন ধরে TB ওষুধ খায়নি",
    baby: "কবিতার বাচ্চা, ওজন 2.3 কেজি",
    question: "রমেশের TB ওষুধ কবে শেষ হবে?",
    editLast: "আগের ভিজিট বদলাও",
    second: "দ্বিতীয়",
  },
  ta: {
    plan: "இன்றைய வேலை சொல்லுங்கள்",
    visit: "சுனிதா, எட்டு மாதம், BP 140 பை 95, கால் வீக்கம், இரும்புச்சத்து மாத்திரை நிறுத்திவிட்டார்",
    correction: "BP 130 பை 95",
    yes: "ஆமாம்",
    no: "இல்லை",
    tb: "ரமேஷ் மூன்று நாளாக TB மருந்து சாப்பிடவில்லை",
    baby: "கவிதாவின் குழந்தை, எடை 2.3 கிலோ",
    question: "ரமேஷின் TB மருந்து எப்போது முடியும்?",
    editLast: "முந்தைய வருகையை மாற்று",
    second: "இரண்டாவது",
  },
  te: {
    plan: "ఈరోజు పని చెప్పండి",
    visit: "సునీత, ఎనిమిది నెలలు, BP 140 బై 95, కాళ్ళ వాపు, ఐరన్ మాత్రలు ఆపేశారు",
    correction: "BP 130 బై 95",
    yes: "అవును",
    no: "లేదు",
    tb: "రమేష్ మూడు రోజులుగా TB మందు వేసుకోలేదు",
    baby: "కవిత బిడ్డ, బరువు 2.3 కిలో",
    question: "రమేష్ TB మందు ఎప్పుడు అయిపోతుంది?",
    editLast: "చివరి సందర్శన మార్చు",
    second: "రెండవ",
  },
};

/** Spoken numbers, not digits — what a recogniser returns when it doesn't format numbers. */
const SPOKEN_BP: Partial<Record<LangCode, string>> = {
  mr: "BP एकशे चाळीस बाय पंचाण्णव",
  bn: "BP একশো চল্লিশ বাই পঁচানব্বই",
  ta: "BP நூற்று நாற்பது பை தொண்ணூற்று ஐந்து",
  te: "BP నూట నలభై బై తొంభై ఐదు",
};

let passed = 0;
const t = (name: string, fn: () => void) => {
  try {
    fn();
    passed++;
  } catch (e) {
    console.error(`✗ ${name}\n  ${(e as Error).message}`);
    process.exitCode = 1;
  }
};

const resolves = (name: string | null, lang: LangCode, id: string) => {
  assert.ok(name, "no name found");
  const m = matchPatient(name, SEED_PATIENTS, { visitType: null });
  // Sunita has a namesake (Sunita Yadav), so "ambiguous" is the right answer there.
  if (id === "p-sunita") assert.ok(m.kind === "exact" || m.kind === "ambiguous", `${lang}: ${m.kind}`);
  else assert.equal(m.kind === "exact" && m.patient.id, id, `${lang}: ${name} → ${m.kind}`);
};

for (const [lang, c] of Object.entries(CASES) as [Exclude<LangCode, "hi">, Case][]) {
  t(`${lang} plan`, () => assert.equal(detectIntent(c.plan, lang).kind, "plan"));
  t(`${lang} yes`, () => assert.equal(detectIntent(c.yes, lang).kind, "yes"));
  t(`${lang} no`, () => assert.equal(detectIntent(c.no, lang).kind, "no"));
  t(`${lang} edit last`, () => assert.equal(detectIntent(c.editLast, lang).kind, "editLast"));
  t(`${lang} question`, () => assert.equal(detectIntent(c.question, lang).kind, "question"));
  t(`${lang} ordinal`, () => assert.equal(detectOrdinal(c.second, lang), 1));

  const v = parseFields(c.visit, SEED_PATIENTS, null, lang);
  t(`${lang} visit name`, () => resolves(v.patientName, lang, "p-sunita"));
  t(`${lang} visit month`, () => assert.equal(v.pregnancyMonth, 8));
  t(`${lang} visit picks the pregnant Sunita`, () => {
    const m = matchPatient(v.patientName ?? "", SEED_PATIENTS, { visitType: v.visitType });
    assert.equal(m.kind === "exact" && m.patient.id, "p-sunita");
  });
  t(`${lang} visit bp`, () => assert.deepEqual([v.bpSystolic, v.bpDiastolic], [140, 95]));
  t(`${lang} visit swelling`, () => assert.deepEqual(v.symptoms, ["swelling"]));
  t(`${lang} visit has no invented next step`, () => assert.equal(v.nextAction, null));
  t(`${lang} visit iron missed`, () => assert.deepEqual(v.medicines.map((m) => [m.name, m.status]), [["iron", "missed"]]));

  const corr = parseFields(c.correction, SEED_PATIENTS, "pregnancy", lang);
  t(`${lang} correction only bp`, () => {
    assert.deepEqual([corr.bpSystolic, corr.bpDiastolic], [130, 95]);
    assert.equal(corr.patientName, null);
    assert.equal(corr.symptoms.length + corr.medicines.length, 0);
  });

  const tb = parseFields(c.tb, SEED_PATIENTS, null, lang);
  t(`${lang} tb name`, () => resolves(tb.patientName, lang, "p-ramesh"));
  t(`${lang} tb type`, () => assert.equal(tb.visitType, "tb"));
  t(`${lang} tb missed 3 days`, () =>
    assert.deepEqual(tb.medicines.map((m) => [m.name, m.status, m.missedDays]), [["tb_medicine", "missed", 3]]));

  const baby = parseFields(c.baby, SEED_PATIENTS, null, lang);
  t(`${lang} baby name`, () => resolves(baby.patientName, lang, "p-kavita-baby"));
  t(`${lang} baby type`, () => assert.equal(baby.visitType, "newborn"));
  t(`${lang} baby weight`, () => assert.equal(baby.weightKg, 2.3));

  const spoken = SPOKEN_BP[lang];
  if (spoken) {
    const b = parseFields(spoken, SEED_PATIENTS, "pregnancy", lang);
    t(`${lang} spoken-number bp`, () => assert.deepEqual([b.bpSystolic, b.bpDiastolic], [140, 95]));
  }
}

// Negation: a symptom said with "no" is not recorded.
t("ta negated swelling", () => assert.deepEqual(parseFields("வீக்கம் இல்லை", SEED_PATIENTS, "pregnancy", "ta").symptoms, []));
t("te negated swelling", () => assert.deepEqual(parseFields("వాపు లేదు", SEED_PATIENTS, "pregnancy", "te").symptoms, []));
t("en negated swelling", () => assert.deepEqual(parseFields("no swelling", SEED_PATIENTS, "pregnancy", "en").symptoms, []));

// Hindi mode is unchanged by the packs.
t("hi still parses brief", () => {
  const e = parseFields("Sunita, aath mahina, BP 140 by 95, pair mein sujan, iron ki goli band kar di", SEED_PATIENTS);
  assert.deepEqual([e.pregnancyMonth, e.bpSystolic, e.bpDiastolic], [8, 140, 95]);
});

console.log(`${passed} passed`);
