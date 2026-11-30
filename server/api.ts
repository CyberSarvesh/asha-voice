import type { IncomingMessage, ServerResponse } from "node:http";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { synthesize, TTS_LANGS, ttsProvider } from "./tts.ts";

/**
 * Tiny backend for the prototype:
 *   GET  /api/health   → is the LLM configured?
 *   POST /api/extract  → transcript → strict JSON visit fields (Claude)
 *   POST /api/sync     → mock "government portal" sync; stores visits in memory
 *   POST /api/tts      → text → MP3 in a female voice (when the phone has no voice for the language)
 *
 * The API key stays here on the server and never reaches the phone.
 */

const SYMPTOMS = [
  "swelling", "headache", "blurred_vision", "dizziness", "fever", "cough", "vomiting",
  "bleeding", "weakness", "stomach_pain", "breathlessness", "not_feeding",
] as const;
const MEDICINES = [
  "iron", "calcium", "folic_acid", "tb_medicine", "bp_medicine", "paracetamol", "ors", "vaccine", "other",
] as const;

const ExtractionSchema = z.object({
  patientName: z.string().nullable(),
  visitType: z.enum(["pregnancy", "newborn", "tb", "elderly"]).nullable(),
  pregnancyMonth: z.number().int().nullable(),
  bpSystolic: z.number().int().nullable(),
  bpDiastolic: z.number().int().nullable(),
  weightKg: z.number().nullable(),
  symptoms: z.array(z.enum(SYMPTOMS)),
  medicines: z.array(
    z.object({
      name: z.enum(MEDICINES),
      status: z.enum(["taken", "missed"]),
      missedDays: z.number().int().nullable(),
    }),
  ),
  // Fixed values so every language's screen can show it translated (see src/i18n/strings next.*).
  nextAction: z.enum(["PHC रेफर", "दोबारा विज़िट"]).nullable(),
});

/** Speech-recognition languages the app offers (BCP-47 → name for the prompt). */
const LANGS: Record<string, string> = {
  "hi-IN": "Hindi", "en-IN": "Indian English", "mr-IN": "Marathi", "bn-IN": "Bengali", "ta-IN": "Tamil", "te-IN": "Telugu",
};

const SYSTEM = `You extract structured visit data from what an ASHA (village health worker in India) said during a home visit.

The speech was transcribed by a speech recogniser for the language named in the request (Hindi, Marathi, Bengali, Tamil, Telugu or Indian English). It may be in that language's native script, romanised, or mixed with English medical words (BP, tablet, kg) and Hindi. Regional accents and code-mixing are normal. Understand it in its own language.

Rules:
- Fill ONLY what she actually said. Anything not mentioned is null (or [] for lists). Never guess or carry over values. A short correction like "BP 130 by 95" must return only the BP fields.
- Numbers may be spoken as words in any of these languages (Hindi "ek sau chaalis" = 140, "pachaanve" = 95, "dhai kilo" = 2.5; Tamil "நூற்று நாற்பது" = 140; Telugu "తొంభై ఐదు" = 95; Bengali "আড়াই কেজি" = 2.5) or English ("one forty" = 140). Always output digits.
- BP is "systolic by diastolic" (also "upar", "/", "over", "बाय").
- Weight is in kilograms; convert grams.
- Local words (examples, not a complete list): Hindi sujan/phulna, Marathi सूज, Bengali ফোলা, Tamil வீக்கம், Telugu వాపు = swelling. "band kar di", "nahi li", "बंद", "খায়নি", "சாப்பிடவில்லை", "వేసుకోలేదు" = medicine missed. TB/tibi/DOTS/காசநோய்/క్షయ medicine = tb_medicine. Iron/IFA/लोह/இரும்பு = iron. A word said with a negation ("வீக்கம் இல்லை", "no swelling") is NOT a symptom.
- missedDays: number of days medicine was missed if she says it ("teen din se"), else null.
- patientName: the matching name FROM THE PATIENT LIST, in Latin letters exactly as listed, when the spoken name (any script, any case ending like "रमेशने", "கவிதாவின்", "কবিতার") clearly refers to it. If no listed name fits, the spoken name romanised. For a newborn, use the mother's name ("Kavita ka bachcha" → "Kavita").
- visitType: pregnancy (months / garbh / delivery), newborn (bachcha / baby), tb, or elderly; null if unclear.
- pregnancyMonth: only if she says the month.
- nextAction: "PHC रेफर" if she says to refer/send to PHC or hospital; "दोबारा विज़िट" if she says to visit again; else null.`;

let client: Anthropic | null = null;
function getClient(): Anthropic | null {
  if (client) return client;
  try {
    // Reads ANTHROPIC_API_KEY (or an `ant auth login` profile) from the environment.
    client = new Anthropic();
    return client;
  } catch {
    return null;
  }
}

const hasCredentials = () =>
  Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE);

async function readJson(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

async function extract(transcript: string, patients: { name: string; type: string }[], lang: string) {
  const c = getClient();
  if (!c) return null;
  const patientList = patients.map((p) => `- ${p.name} (${p.type})`).join("\n");
  const response = await c.beta.messages.parse({
    model: "claude-opus-5-5",
    max_tokens: 4096,
    // Extraction is simple; low effort keeps the doorstep wait short.
    output_config: { effort: "low", format: betaZodOutputFormat(ExtractionSchema) },
    // If a safety classifier declines, the server retries on a suitable model.
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system: SYSTEM,
    messages: [
      {
        role: "user",
        content: `Recogniser language: ${LANGS[lang] ?? "Hindi"} (${lang})\n\nPatients in this ASHA's area:\n${patientList}\n\nWhat she said:\n"""${transcript}"""`,
      },
    ],
  });
  if (response.stop_reason === "refusal") return null;
  return response.parsed_output ?? null;
}

// Daily cap on synthesized characters (TTS_DAILY_CHAR_LIMIT, default 100,000, about 3M a month,
// inside Google's free tier). Repeats of the same line are served from cache and not counted.
const ttsDay = { day: "", chars: 0, seen: new Set<string>() };
function ttsBudget(chars: number, key: string): boolean {
  const today = new Date().toISOString().slice(0, 10);
  if (ttsDay.day !== today) Object.assign(ttsDay, { day: today, chars: 0, seen: new Set<string>() });
  if (ttsDay.seen.has(key)) return true;
  const limit = Number(process.env.TTS_DAILY_CHAR_LIMIT ?? 100_000);
  if (ttsDay.chars + chars > limit) return false;
  ttsDay.chars += chars;
  ttsDay.seen.add(key);
  return true;
}

// In-memory "portal" for the mock sync.
const portal = new Map<string, unknown>();

export async function handleApi(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://localhost");

  if (url.pathname === "/api/health" && req.method === "GET") {
    return send(res, 200, { ok: true, llm: hasCredentials(), tts: ttsProvider() !== null });
  }

  if (url.pathname === "/api/tts" && req.method === "POST") {
    if (!ttsProvider()) return send(res, 503, { error: "tts_not_configured" });
    const body = (await readJson(req)) as { text?: string; lang?: string };
    const text = body.text?.trim();
    if (!text || text.length > 600) return send(res, 400, { error: "bad_text" });
    if (!body.lang || !TTS_LANGS.includes(body.lang)) return send(res, 400, { error: "bad_lang" });
    // A public deployment must not run up the speech bill: cap characters per day.
    // Over the cap the phone simply shows the text (the client falls back on any error).
    if (!ttsBudget(text.length, body.lang + "|" + text)) return send(res, 429, { error: "tts_daily_limit" });
    try {
      const audio = await synthesize(text, body.lang);
      res.writeHead(200, { "Content-Type": "audio/mpeg", "Content-Length": audio.length, "Cache-Control": "private, max-age=86400" });
      res.end(audio);
    } catch (err) {
      console.error("[tts]", (err as Error).message);
      send(res, 502, { error: "tts_failed" });
    }
    return;
  }

  if (url.pathname === "/api/extract" && req.method === "POST") {
    if (!hasCredentials()) return send(res, 503, { error: "llm_not_configured" });
    const body = (await readJson(req)) as { transcript?: string; lang?: string; patients?: { name: string; type: string }[] };
    if (!body.transcript || body.transcript.length > 2000) return send(res, 400, { error: "bad_transcript" });
    try {
      const lang = body.lang && body.lang in LANGS ? body.lang : "hi-IN";
      const fields = await extract(body.transcript, body.patients ?? [], lang);
      if (!fields) return send(res, 422, { error: "no_extraction" });
      return send(res, 200, { fields });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) return send(res, 503, { error: "llm_auth" });
      if (err instanceof Anthropic.RateLimitError) return send(res, 429, { error: "rate_limited" });
      if (err instanceof Anthropic.APIError) {
        console.error("[extract] API error", err.status, err.message);
        return send(res, 502, { error: "llm_error" });
      }
      throw err;
    }
  }

  if (url.pathname === "/api/sync" && req.method === "POST") {
    const body = (await readJson(req)) as { visits?: { id: string }[] };
    const synced: string[] = [];
    for (const v of body.visits ?? []) {
      if (v && typeof v.id === "string") {
        portal.set(v.id, v);
        synced.push(v.id);
      }
    }
    return send(res, 200, { synced, totalOnServer: portal.size });
  }

  return send(res, 404, { error: "not_found" });
}
