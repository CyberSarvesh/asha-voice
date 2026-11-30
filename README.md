# आशा आवाज़ (ASHA Awaaz)

**Live:** https://asha-voice-nfph.onrender.com (open in Chrome, tap **Demo** for the guided tour) · **Pitch deck:** [docs/Asha-Voice-Pitch-Deck.pdf](docs/Asha-Voice-Pitch-Deck.pdf)

A voice-first visit recorder for ASHA workers. She speaks one sentence at the doorstep, the app reads it back, and the registers fill themselves. Danger signs are flagged right away using fixed medical rules.

## Run

```
npm install
npm run dev
```

Open http://localhost:5173 in **Chrome** (desktop or Android), since the Web Speech API (hi-IN) is Chrome-only. To use it on a phone over the LAN, open the `Network:` URL that Vite prints. Mic access needs HTTPS or localhost, so for a real phone use `chrome://flags/#unsafely-treat-insecure-origin-as-secure` or a tunnel such as ngrok.

### With Docker

```
docker compose up --build
```

Open http://localhost:8080. The image runs the tests and builds the app, then serves it with the small API server in `server/index.ts` (Node 24 runs the TypeScript directly). Pick another port with `PORT=3000 docker compose up`. The container runs read-only, as a non-root user, with a health check on `/api/health`. Without Docker, the same production server runs with `npm run build && npm start` (Node 22.18 or newer).

**Voices:** the app always speaks in a female voice. It uses the phone's own voice when it has a female one for the language. Otherwise the server speaks it, if a key is set in `.env`: `AZURE_SPEECH_KEY` + `AZURE_SPEECH_REGION` (Swara, Neerja, Aarohi, Tanishaa, Pallavi, Shruti) or `GOOGLE_TTS_API_KEY` (Google's female voice per language). Audio is cached, so repeated prompts are fetched once. Without a key, a language with no voice on the device is shown on screen only. Microsoft Edge on Windows includes free online female voices for many Indian languages, so it often works there with no key.

**Optional LLM:** copy `.env.example` to `.env` and set `ANTHROPIC_API_KEY`. The `/api/extract` endpoint then uses Claude (structured JSON output) to extract fields. The key stays on the server. If the key is missing, or the phone is offline, extraction falls back to the on-device Hindi parser, so everything still works.

## What's implemented (maps to the brief)

| Brief | Where |
|---|---|
| Home: big mic, date, today's 3 patients | `src/App.tsx` → `Home` |
| "Aaj ka kaam batao" → spoken plan | `useAsha.ts` → `planText` |
| One sentence → fields (name, type, month, BP, weight, symptoms, medicines, next action) | `src/lib/parser.ts` (offline) + `server/api.ts` (Claude, strict JSON) merged in `src/lib/llm.ts` |
| Read-back + "Sahi hai?", "Haan" saves, "BP 130 by 95" changes only BP | `readback.ts`, `useAsha.ts` → `mergeInto` / `progress` |
| Danger rules (red / orange / green, Notify ANM) | `src/lib/rules.ts`, deterministic and never the LLM |
| Pregnancy / Newborn / TB / Daily registers as tables | `App.tsx` → `Registers` |
| Questions ("Ramesh ki TB dawai kab tak hai?") answered from stored data | `src/lib/qa.ts` |
| Noise / <1 s audio / low confidence → "Awaaz saaf nahi aayi", draft kept | `useAsha.ts` → `handleHeard` |
| Missing field → asks only that ("Sunita ji ka BP kitna hai?") | `readback.ts` → `nextMissing` |
| Hindi + English numbers ("ek sau chaalis", "one forty", "dhai kilo"), plus number words in the other languages | `src/lib/normalize.ts` → `wordsToDigits`, `packNumbersToDigits` |
| BP > 250 or < 60 → confirm | `rules.ts` → `bpIsImpossible` |
| Local words (sujan / phulna, goli / dawai, chakkar) and accent spellings ("Suneeta", "tibi") | `vocab.ts`, fuzzy matching in `normalize.ts` |
| Devanagari transcripts from the hi-IN recogniser | `normalize.ts` → `transliterate` |
| Ambiguous name → big buttons, "Kaun si Sunita?" / "Kya aapne yeh kaha?" | `patients.ts` → `matchPatient` |
| Offline: localStorage, "सिंक बाकी" badge, syncs when back online | `store.ts`; tap the 📶 badge to simulate offline |
| "Pichla visit badlo" reopens the last visit | `useAsha.ts` → `editLast` |
| Guided demo (Demo button): 8 captioned scenes covering the plan, a one-sentence visit, a voice correction, the red alert, notifying the ANM, a TB missed dose, a question, and offline save then sync. → or Next skips a scene, Esc ends it. It runs on an in-memory copy, so saved records are restored exactly when it closes. | `useAsha.ts` → `runDemo`, `ui/Tour.tsx` |
| Clinical UI: voice command bar, live transcript with recognised words highlighted, colour + icon + label on every alert, no typing | `src/ui/Shell.tsx`, `src/lib/highlight.ts`, `styles.css` |

Tap the voice command bar (not the mic) to open **उदाहरण वाक्य** (example phrases), the full demo and data reset. The phrases let you tap sample sentences to try every flow without a microphone.

## Languages

The whole app works in **Hindi, English, Marathi, Bengali, Tamil and Telugu**. Tap the 🌐 badge in the top bar to switch. One setting drives everything:

| Layer | Where |
|---|---|
| Screen text (labels, alerts, registers) | `src/i18n/strings/<code>.ts` (`hi.ts` is the source; the build fails if a key is missing) |
| What the app **says** (read-backs, questions, alerts, answers, the plan, examples, the demo) | `src/i18n/voice/<code>.ts` |
| Speech recognition and voice | `src/lib/speech.ts` uses the language's BCP-47 code (`ta-IN` …). Without a voice for the language, replies are shown but not spoken. |
| Offline understanding | `src/lib/lang/<code>.ts` language packs: number words, yes/no, commands, symptoms, medicines, "missed medicine" phrases, units, question words. Each pack is added on top of the Hindi/English base, so mixed speech ("BP 140", "tablet") still works. |
| Online understanding (Claude) | `server/api.ts` is told the recogniser language. Next steps come back as fixed values, so every screen can translate them. |

How the offline parser reads other scripts: Bengali, Tamil, Telugu (and Gujarati, Kannada, Malayalam, Odia) share one layout in Unicode, so `transliterate()` maps them onto Devanagari and then into the same loose Roman form the Hindi parser already uses. Pack words are written in their own script and go through the same path, so both sides always compare in one form. Case endings ("रमेशने", "நாளாக", "కవిత బిడ్డ") match by prefix.

`tests/languages.test.ts` runs the same visit in every language: plan, yes/no, edit-last, questions, ordinals, Sunita's visit (month, BP, swelling, iron stopped), a BP-only correction, Ramesh's missed TB dose with day count, Kavita's baby's weight, BP said as number words, and negation ("வீக்கம் இல்லை").

**Before field use:**
- The Marathi, Bengali, Tamil and Telugu text and vocabulary were written without native-speaker review. Have the medical terms, danger alerts and local words checked, and test with real recordings, since dialects vary by district.
- Speech recognisers usually return digits, but number words are only partly covered (tens, units, hundreds and common BP values). Tamil sometimes fuses tens and units into one word (நாற்பத்தைந்து); these aren't covered yet.
- A spoken voice for each language needs that voice installed on the phone. Android Chrome with Google's speech services usually has them; desktop browsers often don't.

To add a language: add a `LangCode`, a pack in `src/lib/lang/`, screen strings, a voice catalog, an entry in `LOCALES`, and its cases in `tests/languages.test.ts`.

## Tests

```
npm test
```

`parser.test.ts` covers Hindi and English number parsing, Devanagari input, the brief's example sentence, corrections, TB and newborn cases, intents, accent and ambiguous name matching, and all four danger rules. `languages.test.ts` runs the same flows in the other five languages.
