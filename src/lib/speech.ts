/**
 * Browser speech: recognition and text-to-speech for any BCP-47 language
 * (hi-IN by default — the conversation logic is Hindi for now).
 * Both are wrapped in promises so the conversation code can simply `await`.
 */

/* eslint-disable @typescript-eslint/no-explicit-any */
type SR = any;

const SRClass: SR | undefined =
  typeof window !== "undefined" ? (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition : undefined;

export const canListen = Boolean(SRClass);
export const canSpeak = typeof window !== "undefined" && "speechSynthesis" in window;

/** Default conversation language. Every function below takes a BCP-47 tag so other languages can plug in. */
export const DEFAULT_LANG = "hi-IN";

const voiceCache = new Map<string, SpeechSynthesisVoice | null>();

/** Best installed voice for a language: Google voice → exact tag → same base language. */
export function voiceFor(lang: string): SpeechSynthesisVoice | null {
  if (!canSpeak) return null;
  if (voiceCache.has(lang)) return voiceCache.get(lang)!;
  const voices = speechSynthesis.getVoices();
  const base = lang.split("-")[0];
  const v =
    voices.find((x) => x.lang === lang && /google/i.test(x.name)) ??
    voices.find((x) => x.lang === lang) ??
    voices.find((x) => x.lang.replace("_", "-").startsWith(base)) ??
    null;
  if (voices.length) voiceCache.set(lang, v); // don't cache before voices have loaded
  return v;
}

if (canSpeak) speechSynthesis.addEventListener?.("voiceschanged", () => voiceCache.clear());

/** Resolver for a silent (no-voice) pause, so stopSpeaking() ends it as it would real speech. */
let endSilent: (() => void) | null = null;

export function stopSpeaking() {
  if (canSpeak) speechSynthesis.cancel();
  endSilent?.();
}

/** Speak text in `lang`. Resolves when finished (or after a timeout — Chrome sometimes drops `onend`). */
export function speak(text: string, lang: string = DEFAULT_LANG): Promise<void> {
  return new Promise((resolve) => {
    if (!canSpeak || !text) return resolve();
    speechSynthesis.cancel();
    // No installed voice for this language: a different-language voice would garble it.
    // The text is on screen, so just pause for a reading-length moment and move on.
    if (!voiceFor(lang) && speechSynthesis.getVoices().length > 0) {
      const t = setTimeout(end, Math.min(4000, 800 + text.length * 30));
      function end() {
        clearTimeout(t);
        if (endSilent === end) endSilent = null;
        resolve();
      }
      endSilent = end;
      return;
    }
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang;
    const voice = voiceFor(lang);
    if (voice) u.voice = voice;
    u.rate = 0.9; // a little slower — easier to follow
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(finish, 2500 + text.length * 110);
    u.onend = finish;
    u.onerror = finish;
    speechSynthesis.speak(u);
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
