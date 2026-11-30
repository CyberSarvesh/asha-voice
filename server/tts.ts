/**
 * Server-side speech for phones/browsers that have no voice for a language.
 * Always a female voice. Uses whichever key is configured:
 *   AZURE_SPEECH_KEY + AZURE_SPEECH_REGION  → Azure neural voices
 *   GOOGLE_TTS_API_KEY                      → Google Cloud Text-to-Speech
 * Keys stay on the server; the phone only receives MP3 audio.
 */

/** Female neural voice per language (Azure). */
const AZURE_VOICES: Record<string, string> = {
  "hi-IN": "hi-IN-SwaraNeural",
  "en-IN": "en-IN-NeerjaNeural",
  "mr-IN": "mr-IN-AarohiNeural",
  "bn-IN": "bn-IN-TanishaaNeural",
  "ta-IN": "ta-IN-PallaviNeural",
  "te-IN": "te-IN-ShrutiNeural",
};

export const TTS_LANGS = Object.keys(AZURE_VOICES);

export type TtsProvider = "azure" | "google";

export function ttsProvider(): TtsProvider | null {
  if (process.env.AZURE_SPEECH_KEY && process.env.AZURE_SPEECH_REGION) return "azure";
  if (process.env.GOOGLE_TTS_API_KEY) return "google";
  return null;
}

const escapeXml = (s: string) =>
  s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);

async function azure(text: string, lang: string): Promise<Buffer> {
  const region = process.env.AZURE_SPEECH_REGION!;
  const ssml =
    `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${lang}"><voice name="${AZURE_VOICES[lang]}">` +
    `<prosody rate="-8%">${escapeXml(text)}</prosody></voice></speak>`;
  const r = await fetch(`https://${encodeURIComponent(region)}.tts.speech.microsoft.com/cognitiveservices/v1`, {
    method: "POST",
    headers: {
      "Ocp-Apim-Subscription-Key": process.env.AZURE_SPEECH_KEY!,
      "Content-Type": "application/ssml+xml",
      "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
      "User-Agent": "asha-awaaz",
    },
    body: ssml,
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`azure tts ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

/**
 * Female voice per language (Google). WaveNet where the language has one, Standard for Telugu —
 * both sit in Google's larger free tier (the newer Neural2/Chirp voices have a smaller one).
 */
const GOOGLE_VOICES: Record<string, string> = {
  "hi-IN": "hi-IN-Wavenet-A",
  "en-IN": "en-IN-Wavenet-A",
  "mr-IN": "mr-IN-Wavenet-A",
  "bn-IN": "bn-IN-Wavenet-A",
  "ta-IN": "ta-IN-Wavenet-A",
  "te-IN": "te-IN-Standard-A",
};

async function google(text: string, lang: string): Promise<Buffer> {
  const r = await fetch("https://texttospeech.googleapis.com/v1/text:synthesize", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Goog-Api-Key": process.env.GOOGLE_TTS_API_KEY! },
    body: JSON.stringify({
      input: { text },
      voice: { languageCode: lang, name: GOOGLE_VOICES[lang], ssmlGender: "FEMALE" },
      audioConfig: { audioEncoding: "MP3", speakingRate: 0.92 },
    }),
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`google tts ${r.status}`);
  const body = (await r.json()) as { audioContent?: string };
  if (!body.audioContent) throw new Error("google tts: no audio");
  return Buffer.from(body.audioContent, "base64");
}

/** Small in-memory cache: the same prompts ("सही है?", the demo lines) repeat all day. */
const cache = new Map<string, Buffer>();
const CACHE_MAX = 300;

export async function synthesize(text: string, lang: string): Promise<Buffer> {
  const provider = ttsProvider();
  if (!provider) throw new Error("tts_not_configured");
  const key = `${provider}|${lang}|${text}`;
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key); // refresh LRU position
    cache.set(key, hit);
    return hit;
  }
  const audio = provider === "azure" ? await azure(text, lang) : await google(text, lang);
  cache.set(key, audio);
  if (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value!);
  return audio;
}
