import assert from "node:assert/strict";
import { detectIntent, parseFields } from "../src/lib/parser";
import { prepare, transliterate } from "../src/lib/normalize";
import { matchPatient, SEED_PATIENTS } from "../src/lib/patients";
import { checkDanger } from "../src/lib/rules";
import { emptyFields } from "../src/lib/types";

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

// Numbers
t("hindi hundreds", () => assert.equal(prepare("ek sau chaalis by pachaanve"), "140 by 95"));
t("english one forty", () => assert.equal(prepare("one forty by ninety five"), "140 by 95"));
t("devanagari numbers", () => assert.equal(prepare("एक सौ चालीस बाय पचानवे"), "140 baay 95"));
t("devanagari digits", () => assert.equal(prepare("१४० बाय ९५"), "140 baay 95"));
t("saat vs saath", () => assert.equal(prepare("saat saath"), "7 60"));
t("bp 100 by 60 keeps zeros", () => {
  const e = parseFields("BP 100 by 60", SEED_PATIENTS);
  assert.deepEqual([e.bpSystolic, e.bpDiastolic], [100, 60]);
});
t("dhai kilo", () => assert.equal(prepare("dhai kilo"), "2.5 kilo"));
t("translit sujan", () => assert.equal(transliterate("सूजन"), "soojan"));

// Brief example, Roman
const brief = parseFields("Sunita, aath mahina, BP 140 by 95, pair mein sujan, iron ki goli band kar di", SEED_PATIENTS);
t("brief name", () => assert.equal(brief.patientName?.toLowerCase(), "sunita"));
t("brief type", () => assert.equal(brief.visitType, "pregnancy"));
t("brief month", () => assert.equal(brief.pregnancyMonth, 8));
t("brief bp", () => assert.deepEqual([brief.bpSystolic, brief.bpDiastolic], [140, 95]));
t("brief swelling", () => assert.deepEqual(brief.symptoms, ["swelling"]));
t("brief iron missed", () => assert.deepEqual(brief.medicines.map((m) => [m.name, m.status]), [["iron", "missed"]]));

// Same sentence as Chrome hi-IN would return it
const dev = parseFields("सुनीता आठ महीना बीपी 140 बाय 95 पैर में सूजन आयरन की गोली बंद कर दी", SEED_PATIENTS);
t("dev name", () => assert.ok(dev.patientName));
t("dev month", () => assert.equal(dev.pregnancyMonth, 8));
t("dev bp", () => assert.deepEqual([dev.bpSystolic, dev.bpDiastolic], [140, 95]));
t("dev swelling", () => assert.deepEqual(dev.symptoms, ["swelling"]));
t("dev iron missed", () => assert.equal(dev.medicines[0]?.status, "missed"));

// Correction
const corr = parseFields("BP 130 by 95", SEED_PATIENTS);
t("correction only bp", () => {
  assert.deepEqual([corr.bpSystolic, corr.bpDiastolic], [130, 95]);
  assert.equal(corr.patientName, null);
  assert.equal(corr.pregnancyMonth, null);
});

// Newborn & TB
const baby = parseFields("Kavita ka baccha, vajan do kilo teen sau gram, doodh theek pee raha", SEED_PATIENTS);
t("baby weight", () => assert.equal(baby.weightKg, 2.3));
t("baby type", () => assert.equal(baby.visitType, "newborn"));
const tb = parseFields("Ramesh ne teen din se TB ki dawai nahi li, khansi hai", SEED_PATIENTS);
t("tb missed days", () => assert.deepEqual(tb.medicines, [{ name: "tb_medicine", status: "missed", missedDays: 3 }]));
t("tb cough", () => assert.deepEqual(tb.symptoms, ["cough"]));
t("no swelling negation", () => assert.deepEqual(parseFields("sujan nahi hai", SEED_PATIENTS).symptoms, []));

// Intents
t("plan", () => assert.equal(detectIntent("Aaj ka kaam batao").kind, "plan"));
t("plan dev", () => assert.equal(detectIntent("आज का काम बताओ").kind, "plan"));
t("yes", () => assert.equal(detectIntent("हाँ").kind, "yes"));
t("yes roman", () => assert.equal(detectIntent("haan sahi hai").kind, "yes"));
t("no", () => assert.equal(detectIntent("nahi").kind, "no"));
t("edit last", () => assert.equal(detectIntent("Pichla visit badlo").kind, "editLast"));
t("question", () => assert.equal(detectIntent("Ramesh ki TB dawai kab tak hai?").kind, "question"));
t("visit", () => assert.equal(detectIntent("BP 130 by 95").kind, "visit"));

// Patient matching
t("accent Suneeta + pregnancy → pregnant Sunita", () => {
  const m = matchPatient("Suneeta", SEED_PATIENTS, { visitType: "pregnancy" });
  assert.equal(m.kind === "exact" && m.patient.id, "p-sunita");
});
t("Sunita without context is ambiguous", () => assert.equal(matchPatient("Sunita", SEED_PATIENTS).kind, "ambiguous"));
t("Sunita Yadav exact", () => {
  const m = matchPatient("Sunita Yadav", SEED_PATIENTS, { fullText: "sunita yadav bp" });
  assert.equal(m.kind === "exact" && m.patient.id, "p-sunita-yadav");
});
t("unknown name", () => assert.equal(matchPatient("Meena", SEED_PATIENTS).kind, "none"));

// Danger rules
const f = (o: Partial<ReturnType<typeof emptyFields>>) => ({ ...emptyFields(), ...o });
t("red preeclampsia", () =>
  assert.equal(checkDanger(f({ visitType: "pregnancy", bpSystolic: 140, bpDiastolic: 95, symptoms: ["swelling"] })).level, "red"));
t("orange high bp", () =>
  assert.equal(checkDanger(f({ visitType: "pregnancy", bpSystolic: 142, bpDiastolic: 88 })).level, "orange"));
t("orange tb missed", () =>
  assert.equal(checkDanger(f({ visitType: "tb", medicines: [{ name: "tb_medicine", status: "missed", missedDays: 3 }] })).level, "orange"));
t("red low birth weight", () => assert.equal(checkDanger(f({ visitType: "newborn", weightKg: 2.3 })).level, "red"));
t("green", () => assert.equal(checkDanger(f({ visitType: "newborn", weightKg: 3.1 })).level, "green"));

console.log(`${passed} passed`);
