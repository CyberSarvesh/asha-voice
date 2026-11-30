/**
 * Speech in and out for any BCP-47 language.
 * Out: always a female voice — the phone's own if it has one, else the server's (/api/tts).
 * Both directions are wrapped in promises so the conversation code can simply `await`.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type SR = any;

const SRClass: SR | undefined =
  typeof window !== "undefined" ? (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition : undefined;

export const canListen = Boolean(SRClass);
export const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

/** Default conversation language. Every function below takes a BCP-47 tag so other languages can plug in. */
export const DEFAULT_LANG = "hi-IN";

/* ---------- choosing a voice ---------- */

// Voice names don't carry gender, so go by the names the common engines ship
// (Windows / Edge natural voices, Apple, Google, Android).
const FEMALE = /female|zira|hazel|susan|heera|kalpana|swara|neerja|aarohi|tanishaa|pallavi|shruti|ananya|lekha|veena|isha|sangeeta|soumya|samantha|karen|moira|tessa|fiona|victoria|aria|jenny|sonia|libby/i;
const MALE = /\bmale\b|david|mark|george|james|ravi|hemant|madhur|prabhat|valluvar|mohan|bashkar|manohar|rishi|daniel|alex|fred|guy|ryan|prakash/i;

export type VoiceGender = "female" | "male" | "unknown";

export function voiceGender(v: SpeechSynthesisVoice): VoiceGender {
  if (/female/i.test(v.name)) return "female";
  if (MALE.test(v.name)) return "male";
  if (FEMALE.test(v.name)) return "female";
  // Chrome's desktop Google voices ("Google हिन्दी", "Google US English") are female.
  if (/^google/i.test(v.name)) return "female";
  return "unknown";
}

function score(v: SpeechSynthesisVoice, lang: string): number {
  const tag = v.lang.replace("_", "-");
  let s = tag.toLowerCase() === lang.toLowerCase() ? 40 : tag.startsWith(lang.split("-")[0]) ? 20 : -1000;
  const g = voiceGender(v);
  s += g === "female" ? 30 : g === "unknown" ? 10 : 0;
  if (/natural|neural|online|enhanced|premium/i.test(v.name)) s += 8; // better-sounding engines
  if (/google/i.test(v.name)) s += 4;
  return s;
}

const voiceCache = new Map<string, SpeechSynthesisVoice | null>();

/** Best installed voice for a language, female first. Null when none speaks the language. */
export function voiceFor(lang: string): SpeechSynthesisVoice | null {
  if (!canSpeak) return null;
  if (voiceCache.has(lang)) return voiceCache.get(lang)!;
  const voices = speechSynthesis.getVoices();
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = 0;
  for (const v of voices) {
    const s = score(v, lang);
    if (s > bestScore) [best, bestScore] = [v, s];
  }
  if (voices.length) voiceCache.set(lang, best); // don't cache before voices have loaded
  return best;
}

if (canSpeak) speechSynthesis.addEventListener?.("voiceschanged", () => voiceCache.clear());

/* ---------- server voice (female, every language) ---------- */

let serverTts = false;
/** Ask the server once whether it can speak (a TTS key is configured). */
export const serverTtsReady: Promise<boolean> =
  typeof window === "undefined"
    ? Promise.resolve(false)
    : fetch("/api/health", { signal: AbortSignal.timeout(4000) })
        .then((r) => (r.ok ? r.json() : {}))
        .then((b: { tts?: boolean }) => (serverTts = Boolean(b.tts)))
        .catch(() => false);

/** Can the app speak this language at all (phone voice or server voice)? */
export const canSpeakLang = (lang: string) => Boolean(voiceFor(lang)) || serverTts;

/** Recently fetched audio, so "सही है?" and friends don't hit the network every time. */
const audioCache = new Map<string, string>();
let current: HTMLAudioElement | null = null;

async function fetchAudio(text: string, lang: string): Promise<string> {
  const key = `${lang}|${text}`;
  const hit = audioCache.get(key);
  if (hit) return hit;
  const r = await fetch("/api/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text, lang }),
    signal: AbortSignal.timeout(12000),
  });
  if (!r.ok) throw new Error(`tts ${r.status}`);
  const url = URL.createObjectURL(await r.blob());
  audioCache.set(key, url);
  if (audioCache.size > 60) {
    const [k, old] = audioCache.entries().next().value!;
    URL.revokeObjectURL(old);
    audioCache.delete(k);
  }
  return url;
}

/* ---------- speaking ---------- */

/** Ends whatever is "speaking" now (browser voice, server audio, or a silent pause). */
let endCurrent: (() => void) | null = null;
/** Bumped by every speak()/stop, so a slow audio fetch can't start talking over something newer. */
let speakSeq = 0;

export function stopSpeaking() {
  speakSeq++;
  if (canSpeak) speechSynthesis.cancel();
  current?.pause();
  current = null;
  endCurrent?.();
}

function browserSpeak(text: string, lang: string, voice: SpeechSynthesisVoice, resolve: () => void) {
  const u = new SpeechSynthesisUtterance(text);
  u.lang = lang;
  u.voice = voice;
  u.rate = 0.9; // a little slower — easier to follow
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (endCurrent === finish) endCurrent = null;
    resolve();
  };
  const timer = setTimeout(finish, 2500 + text.length * 110); // Chrome sometimes drops `onend`
  u.onend = finish;
  u.onerror = finish;
  endCurrent = finish;
  speechSynthesis.speak(u);
}

function serverSpeak(url: string, resolve: () => void) {
  const audio = new Audio(url);
  current = audio;
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(timer);
    if (endCurrent === finish) endCurrent = null;
    if (current === audio) current = null;
    resolve();
  };
  const timer = setTimeout(finish, 30000);
  audio.onended = finish;
  audio.onerror = finish;
  endCurrent = finish;
  audio.play().catch(finish); // autoplay blocked → don't hang the conversation
}

function silentPause(text: string, resolve: () => void) {
  const t = setTimeout(end, Math.min(4000, 800 + text.length * 30));
  function end() {
    clearTimeout(t);
    if (endCurrent === end) endCurrent = null;
    resolve();
  }
  endCurrent = end;
}

/**
 * Speak text in `lang`, in a female voice where possible:
 * phone's female voice → server voice → phone's other voice → (text only) a reading-length pause.
 * Resolves when finished.
 */
export function speak(text: string, lang: string = DEFAULT_LANG): Promise<void> {
  stopSpeaking();
  const mine = ++speakSeq;
  return new Promise((resolve) => {
    if (!text || (!canSpeak && !serverTts)) return resolve();
    const voice = voiceFor(lang);
    if (voice && voiceGender(voice) === "female") return browserSpeak(text, lang, voice, resolve);

    const fallback = () => {
      if (mine !== speakSeq) return resolve(); // stopped or replaced while fetching
      if (voice) browserSpeak(text, lang, voice, resolve);
      else silentPause(text, resolve);
    };
    if (serverTts && navigator.onLine) {
      // While the audio loads, stopSpeaking() should still end this promise.
      endCurrent = () => {
        endCurrent = null;
        resolve();
      };
      fetchAudio(text, lang)
        .then((url) => (mine === speakSeq ? serverSpeak(url, resolve) : resolve()))
        .catch(fallback);
      return;
    }
    fallback();
  });
}

export interface Heard {
  transcript: string;
  confidence: number; // 0..1, 0 when the browser doesn't report it
  durationMs: number;
}

let active: SR | null = null;

export function stopListening() {
  try {
    active?.stop();
  } catch {
    /* already stopped */
  }
}

/**
 * Listen for one utterance in `lang` (default hi-IN). `onInterim` streams partial text for the UI.
 * Resolves with an empty transcript on silence/no-speech so the caller can say
 * "Awaaz saaf nahi aayi".
 */
export function listen(onInterim?: (text: string) => void, lang: string = DEFAULT_LANG): Promise<Heard> {
  return new Promise((resolve, reject) => {
    if (!SRClass) return reject(new Error("unsupported"));
    stopListening();
    const rec: SR = new SRClass();
    active = rec;
    rec.lang = lang;
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;

    let speechStart = 0;
    let speechEnd = 0;
    const started = performance.now();
    let finalText = "";
    let confidence = 0;
    let settled = false;

    const done = () => {
      if (settled) return;
      settled = true;
      active = null;
      const end = speechEnd || performance.now();
      const start = speechStart || started;
      resolve({ transcript: finalText.trim(), confidence, durationMs: Math.max(0, end - start) });
    };

    rec.onspeechstart = () => (speechStart = performance.now());
    rec.onspeechend = () => (speechEnd = performance.now());
    rec.onresult = (ev: any) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) {
          finalText += r[0].transcript + " ";
          confidence = r[0].confidence ?? 0;
        } else {
          interim += r[0].transcript;
        }
      }
      onInterim?.((finalText + interim).trim());
    };
    rec.onerror = (ev: any) => {
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
        settled = true;
        active = null;
        reject(new Error("mic-denied"));
        return;
      }
      done(); // no-speech / network / aborted → treat as unclear audio
    };
    rec.onend = done;
    try {
      rec.start();
    } catch (e) {
      settled = true;
      reject(e);
    }
  });
}
