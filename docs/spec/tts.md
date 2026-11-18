<!-- SPDX-License-Identifier: Apache-2.0 -->

# Text to speech (offline)

Speech made on the user's device from text, with no request to anyone else. Alpha scope
(owner decisions, 2026-11-18): Chinese and English, one model, the Video editor's Voice lane,
the Audio editor and the agent op `tts`. Slides narration and read-aloud (Docs, PDF, e-books)
come later. Proof of concept and licence review: `../tmp/tts-poc/` (not in git).

## 1. Decisions (owner, 2026-11-18)

- **One model:** Kokoro-82M v1.1-zh (Apache-2.0) for both Chinese and English, from the
  `onnx-community/Kokoro-82M-v1.1-zh-ONNX` export, provenance and SHA in
  `tools/tts/model/README.md`. Its model card says the Chinese speakers' data was "licensed
  from LongMaoData"; the owner accepts that note, and it is stated on `/licenses`, in
  `NOTICE` and in `ASSET-MODIFICATIONS.md`.
- **Quantisation:** q4 (int4 weight-only, 47 MB raw, 42 MB Brotli; owner, 2026-11-18, after
  listening to the samples made by `tools/tts/model/`). Only q4 is shipped; q8 and q8w stay
  outside the repository for reference.
- **Voices:** Chinese `zf_001` (woman) and `zm_010` (man); English `af_maple`, `af_sol` and
  `bf_vale` (British), all women: v1.1-zh has no English man's voice. The English choice may
  still change after the owner has listened; Kokoro v1.0 is the fallback (not now).
- **No GPL in shipped code.** espeak-ng and misaki may be used only at development time, to
  generate the expected outputs of the golden tests. English uses CMUdict (BSD); misaki's
  dictionaries are not shipped (their source is unconfirmed). Chinese uses the jieba
  dictionary (MIT) trimmed by frequency to about 100,000 words, and pypinyin's default
  phrase and single-character data (MIT); never pypinyin-dict's `large_pinyin` (it merges
  CC-CEDICT, CC BY-SA). Number reading is our own code (num2words is LGPL).

## 2. Package `@gladoffice/tts`

`packages/tts`, Apache-2.0, no UI. Runs in a Worker and in Node (the CLI and MCP). No browser
global outside `src/worker.ts` and `src/client.ts`.

- `src/g2p/zh/`: Chinese text to Kokoro v1.1 phonemes (3).
- `src/g2p/en/`: English text to Kokoro phonemes (4).
- `src/g2p/index.ts`: `phonemize(text, lang, data)`: splits the text into runs; Chinese
  runs go to the Chinese G2P, which hands Latin-script words to the English G2P.
- `src/tokenize.ts`: phonemes to token ids with the model's vocabulary (a constant in code,
  from the export's `config.json`), padded with 0 at both ends, at most 510 tokens.
- `src/chunk.ts`: splits text into chunks at sentence ends (then clause marks, then
  spaces) so that each chunk's tokens fit; never cuts inside a word.
- `src/synth.ts`: given an opened model (a function `run(ids, style, speed) →
  { audio, durations }`, so the same code runs on onnxruntime-web and onnxruntime-node),
  generates chunk after chunk, yields each chunk's audio as soon as it is ready
  (streaming), and stops at once when its `AbortSignal` fires (Cancel).
- `src/timing.ts`: word times from the model's per-token durations (frames of 600 samples
  at 24 kHz, 25 ms): each word's start and end are the frame edges of its first and last
  token, accurate to one frame. Punctuation and spaces belong to no word.
- Output: mono 24 kHz float PCM; WAV (16-bit) through the existing WAV writer
  (`@gladoffice/audio-core`, never a new one); word times `{ t0, t1, text }[]` in
  seconds; subtitle files through the video subtitle module (5).
- Loudness: each result is peak-normalised to −1 dBFS; leading and trailing silence longer
  than 150 ms is trimmed (the model leaves about 0.75 s); word times move with the trim.

- **As built (runtime, 2026-11-18):** `phonemize(text, lang, g2p)` takes the two G2Ps with
  their data bound (`{ zh: (text, en) => zhG2P(text, zhData, en), en: (text) =>
  enG2P(text, enData) }`); in English text a run of Han characters and CJK marks, with the
  digits attached to it (a year written in digits before its Han suffix), goes to the Chinese G2P. `tokenizeWords(words)` reads
  exactly `phonemeString(words)` and keeps each word's token span (joins belong to no word).
  Chunks are one sentence each (so the first is heard soon); a sentence over 510 tokens is
  cut at clause marks, then between words, packing as many as fit. Levelling is per chunk
  (as Piper does per sentence): silence beyond 150 ms trimmed at either end, then the peak
  at −1 dBFS, so streamed chunks and the joined result sound the same. A voice file is
  float32 [510 × 256]; a chunk of n tokens (pads not counted) uses row min(n, 509). Word
  times are seconds in the whole result; a mark has no time, but its text joins the word
  before it (an opening mark the word after), so captions show it ("there." not "there").
  `synthesize(model, words, voice, { speed, signal })` streams `SpeechChunk`s;
  `synthesizeAll` and `collect` give a `SpeechResult`. The model's outputs:
  `waveform` (float32 [samples]) and `duration` (int64 [n], frames of 600 samples, pads
  included; samples = Σ duration × 600 exactly), as the onnx-community export has them.

## 3. Chinese G2P (`src/g2p/zh/`)

- **Segmentation:** maximum-probability path over the DAG of the trimmed jieba dictionary
  (log frequencies), as jieba's default mode without HMM for unknown words.
- **Pinyin:** a word's reading from the phrase data; otherwise each character's most
  common reading. Polyphones are decided by the word (yinhang reads hang, xingzou reads
  xing).
- **Tone sandhi:** third-tone sandhi (3-3 becomes 2-3, in words and across short word
  groups as misaki's rule does); yi "one" keeps tone 1 before a pause, at the end and in
  numbers, ordinals and dates (shi yi yue, "November", and di yi, "first"), takes tone 2
  before a fourth tone and tone 4 before other tones; bu "not" takes tone 2 before a
  fourth tone; neutral tones of reduplicated and suffix syllables (men, de, le, zi in words)
  and of the question and mood particles (ma, ne, ba). The POC's misaki rule wrongly gave
  "November" yi tone 2; we keep tone 1. The golden fixture holds the Chinese examples.
- **Numbers:** years read digit by digit (2026 nian: er ling er liu nian), cardinals with
  wan, yi and ling (10086: yi wan ling ba shi liu), decimals (3.14: san dian yi si),
  percentages (42.5%: bai fen zhi si shi er dian wu), dates (year-month-day in Chinese,
  2026-11-18, 11/18), times (14:05: shi si dian ling wu fen), money (yuan with jiao and
  fen, dollars as mei yuan), phone-like digit strings digit by digit, and liang for 2
  before measure words where usual.
- **Mixed text:** Latin-script words and numbers inside Chinese go to the English G2P
  (4) and are joined as misaki does.
- **Output:** misaki `ZHG2P(version="1.1")`'s scheme, the zhuyin and tone-digit tokens
  Kokoro v1.1 was trained on (bopomofo letters, a few Han characters standing for finals,
  and tone digits 1 to 5; see the fixture); `/` between words.
- **Data** (in the `tts` pack, 6): the trimmed jieba dictionary, the phrase readings and the
  character readings, built by `tools/tts/zh/` from pinned upstream versions (licence files
  checked and recorded). Loaded once per worker.
- **Golden tests** (`tests/g2p-zh.test.ts`): about 300 sentences covering polyphones,
  sandhi, numbers, dates, money and mixed text. The expected outputs are generated at
  development time by misaki with the same data (pypinyin default, not `large_pinyin`;
  `tools/tts/zh/golden.py`) and checked by hand; every case where we differ on purpose
  ("November" and other misaki rule errors) is listed in the test with its reason.

## 4. English G2P (`src/g2p/en/`)

- **Lexicon:** CMUdict (BSD; licence kept), ARPAbet mapped to misaki's American phoneme set
  (the diphthong letters `A I O W Y`, `ᵊ`, `ɾ`/`T` and stress marks `ˈ ˌ`), the set Kokoro
  was trained on. Words with several pronunciations take the first, except a small table
  of common heteronyms decided by the next word or part of speech (read, live, lead, the
  articles before vowels).
- **Normalisation** (our own code): cardinals, decimals, ordinals, years (2026 → twenty
  twenty-six), currency ($1.2 million → one point two million dollars), percentages, dates
  (March 3, 2026), times, common abbreviations (Mr., Dr., e.g., etc., units), and acronyms
  spelled out.
- **Out-of-vocabulary words:** split compounds and known affixes first (GladOffice → Glad
  + Office), then a rule-based letter-to-sound pass with default stress.
- **Golden tests** (`tests/g2p-en.test.ts`): about 300 sentences against misaki's output
  (`tools/tts/en/golden.py`). Where CMUdict and misaki's dictionaries legitimately differ
  (stress, reduced vowels, regional variants), the test compares with a documented
  tolerance: phoneme edit distance per word at most 1 and stress ignored, and the share of
  exact words is reported and may not fall.
- **Data and results (2026-11-18):** CMUdict at commit `74790861f6` (provenance in
  `tools/tts/en/README.md`); `files/en/lexicon.txt` keeps one pronunciation per word and drops
  the regular inflections the runtime rebuilds (95,499 of 126,037 words, 1.4 MiB, 613 KiB
  gzipped). Golden set: 311 sentences, 2,222 words, 92 % exact and 98.5 % within the
  tolerance. On purpose we differ from misaki where it spells unit symbols (5 kg → five
  kilograms), keeps abbreviations as written (Lt., Prof., Fig.) or reads St. after a name as
  Saint; dates read the day as a cardinal (March 3 → three), as misaki does.

## 5. Captions with word timing

- Subtitle writers stay in one module, `packages/artboard/src/video/subtitles.ts`: it gains
  an **ASS** writer (Advanced SubStation Alpha, with per-word karaoke timing `{\k}` from the
  word times) beside SRT and VTT. Tests: `writes an ASS file with a karaoke tag per word`,
  `ASS times round to centiseconds and never overlap`.
- Words are grouped into cues of at most about 42 characters (English) or 20 characters
  (Chinese), breaking at sentence and clause marks first, each cue at least 200 ms.
- A caption cue may carry `words?: { t0, t1, text }[]` (ms on the cue's clock, the
  video-gaps line's item 7 field; added minimally here if that line has not landed).

- **As built:** `wordsToCues(words, lang, at = 0)` and `writeAss(cues, { width, height })` in
  `subtitles.ts` (pure); `captionsFile(doc, 'ass')` writes it. Every sentence end cuts a
  cue; a cue that would grow past its length is cut after its last clause mark, else before
  the word; words are joined with a space except next to Chinese or Japanese. ASS: white
  text, the unsung part grey, a dark outline, bottom centre, size 5 % of the short side;
  `{\k}` per word with the gaps between words as their own `{\k}`. A cue's `words` move with
  it (`setCue`) and are dropped when its text is edited.

## 6. Files on use

- Nothing is downloaded or bundled for any editor's first open; `node
  tools/check-web-build.mjs` passes with unchanged budgets.
- The model (q4), the five voices and the G2P data live in a packed folder,
  `packages/tts/files/`, group `tts` (`tools/packs`, optional until its pack is published:
  recorded for push day), fetched by `bun run assets:fetch`.
- The build copies them into `tts/<hash>/` (named by their content), compressed as gzip
  pieces of at most 20 MiB (the host serves at most 25 MiB a file and does not compress
  unknown types), listed in `files.json`, and the worker joins and decompresses them
  (`DecompressionStream`), counting bytes for its progress bar.
- **One mechanism:** the cut-out's download, piece list and onnxruntime loader are
  generalised into one shared export used by both the cut-out and speech, and the
  onnxruntime-web runtime files are served once for both. `bun run check:duplicates`
  passes.
- The service worker keeps the files in a cache that is not versioned
  (`gladoffice-tts`), cache first, and drops another release's folder; `_headers` gives
  them a year's immutable caching (as `/cutout/*`).
- **First use:** a dialog says what will be downloaded and its size, with a progress bar
  and Cancel; Cancel stops the download and keeps nothing partial; a failed download says
  so and offers Retry.
- **About** includes the speech files in the offline-files line and Remove deletes them.

- **As built (2026-11-18):** the shared mechanism is `@gladoffice/heavy-files`
  (architecture.md, Heavy files on use); the folders are declared in
  `apps/web/config/heavy-files.ts`. `tts/<hash>/` holds, each gzipped and cut into pieces of
  at most 20 MiB: `model.onnx.gz` (`model.onnx.0.gz`, … for the q8 model), `voices/<id>.bin.gz`,
  `zh/dict.txt.gz`, `zh/phrases.txt.gz`, `zh/chars.txt.gz`, `en/lexicon.txt.gz` and
  `files.json`. Notes and licences in `packages/tts/files/` are not served; they go to the
  third-party notices (`tools/gen-web-notices.mjs`, which needs a full licence text there
  when the model is present). The runtime is the shared `ort/<hash>/` (WebAssembly only for
  speech: the POC found WebGPU no faster for this model). First use downloads the model, the
  G2P data and the runtime (progress counted on the compressed bytes); each voice is its own
  file (`voices/<id>.bin.gz`, about 0.5 MB) fetched when that voice is first used and kept
  like the other speech files; `availability()` counts one voice in the first-use size. Cancel during the first download aborts every request and deletes what
  the service worker stored of the folder (`forgetStored`). Speech files are not in the
  Install dialog's full offline plan.
- **Worker protocol** (`src/protocol.ts`): `speak { id, request, folder, ort }` →
  `progress { loaded, total }` (first use), `chunk { chunk }` (audio transferred), `done`, or
  `error { message }` (`AbortError` after Cancel); `cancel { id }` stops a queued or running
  request at once. The model opens once per worker and is kept; a failed open is forgotten.
  The client (`src/client.ts`) keeps one worker for the page and never terminates it on
  Cancel. `availability()` reads `files.json`: `ready` when the model's first piece is in the
  cache. The Node entry (`src/node.ts`) runs the same `speakOpened` on onnxruntime-web's own
  Node build (its WebAssembly), reading `packages/tts/files/` directly, with no new
  dependency.

## 7. Video editor: Voice lane

- The Voice lane's menu gains **Generate narration from text…**: a dialog with the text,
  the voice (the five voices, by language), the speed (0.5 to 2, absent 1) and **Preview**
  (plays the first sentence). Generate adds one audio clip on the Voice lane at the
  playhead and captions with word timing for its span (replacing captions it overlaps
  after a confirmation), as one undo step.
- **As built (video, 2026-11-18):** the item is in the Voice lane's `+` popover
  (`components/video/audio/AddClipMenu.svelte`, `data-voice-narration`, docs/spec/video.md
  3); a click closes the popover and calls `generateNarration` (`audio/narrate.ts`), which
  imports `@gladoffice/tts-ui` on use and calls `openSpeechDialog({ mode: 'narration',
  lang, target })`. Nothing of tts or tts-ui is in the video editor's first open.
- `addNarration(doc, { speech, at, name, cues })` (`packages/artboard/src/video/
  narration.ts`, pure) → `{ doc, clip }` or `{ refusal }` (`ClipRefusal` of
  `video/clips.ts`): the clip is `{ track: 'voice', src, name, start: at, duration }`
  with `src` the speech as 16-bit mono WAV (`@gladoffice/audio-core/wav` `writeWav`) in a
  data URL and `duration` the speech's length; every caption that overlaps
  `[at, at + duration)` is removed and `cues` (from `wordsToCues(words, lang, at)` of
  `video/subtitles.ts`, with `words` in ms) are added. The caller asks first when
  `overlappingCues(doc, at, duration)` finds any, then applies the result with one
  `editor.mapDocument` (one undo step). The clip's name is the text's first 40
  characters (an ellipsis when cut). The agent op (9) calls the same `addNarration`.
- Acceptance (`video/narration.test.ts`): `addNarration adds one voice clip at the
  playhead`, `addNarration adds word-timed captions for the clip's span`, `addNarration
  replaces overlapping captions`, `addNarration refuses a full video and changes nothing`;
  (`components/video/audio/narrate.test.ts`): `Generate narration from text opens the
  speech dialog and applies the result as one undo step`, `overlapping captions are
  replaced only after the confirmation`; E2E `e2e/web/tts-narration.spec.ts`: `generate
  narration adds a voice clip and word-timed captions`.

## 8. Audio editor

- **Insert speech…** (Insert menu): the same dialog without captions; the speech is
  inserted at the cursor, resampled to the document's rate, as one undo step.

## 9. Agent op `tts`

- In the app, the CLI and MCP: `tts { text, voice?, speed?, lang? }` → audio (a WAV file in
  the CLI, a clip in the app) and word times; the CLI also writes `.srt`, `.vtt` or `.ass`
  on request. In a video document it is the Voice lane action of 7; in an audio document
  the action of 8. Parity tests as for every op; SKILL and `agents.md` updated.

## 10. Acceptance

- `tests/tokenize.test.ts`: `maps phonemes to the model's ids and pads both ends`,
  `refuses more than 510 tokens`.
- `tests/chunk.test.ts`: `splits at sentence ends and keeps every chunk under the token
  limit`, `never cuts inside a word`.
- `tests/timing.test.ts`: `word times follow the token durations within one frame`,
  `word times move with the trimmed silence`.
- `tests/synth.test.ts`: `streams chunk after chunk`, `stops at once on Cancel`.
- `tests/g2p-zh.test.ts`, `tests/g2p-en.test.ts`: the golden sets (3, 4).
- `apps/web/tests/service-worker-cache.test.ts`: `keeps speech files across releases and
  drops another release's folder`; `apps/web/tests/offline-files.test.ts`: `measures and
  removes the speech cache`.
- E2E (Chromium): `generate narration adds a voice clip and word-timed captions` (then Save
  As MP4 and `tools/verify-mp4.mjs` finds audio), `insert speech adds speech at the cursor`,
  `the speech download can be cancelled and retried`.

## 11. Public API (lead, 2026-11-18)

Fixed first so the runtime, the editors and the op are built in parallel; changed only
through the lead.

- `@gladoffice/tts` (pure, Worker and Node): the types in `src/api.ts` (`TtsLang`,
  `TtsVoice`, `WordTime` in seconds, `SpeakRequest`, `SpeechChunk`, `SpeechResult`,
  `DownloadProgress`, `SpeakOptions`, `SpeechAvailability`, `SpeechEngine`), `VOICES`, the
  G2P (`src/g2p/`), tokenizer, chunking, timing and WAV helpers.
- `@gladoffice/tts/client`: `speech: SpeechEngine` in the browser (a Worker; loaded on use).
- `@gladoffice/tts/node`: a `SpeechEngine` for the CLI and MCP, reading `packages/tts/files/`.
- `@gladoffice/tts-ui`: `openSpeechDialog({ mode: 'narration' | 'insert', lang, text?, target?,
signal? }) → Promise<{ speech, text, voice, speed, speechLang } | null>`; the dialog holds
  the first-use download (size, progress, Cancel, Retry). Loaded only when opened.
- Subtitles (`packages/artboard/src/video/subtitles.ts`): `writeSrt`, `writeVtt`, `writeAss`
  (cues with optional `words`), `wordsToCues(words, lang, at = 0)` (ms cues with `words` in ms).
- A `WordTime`'s text carries the marks after the word ("there."), so captions keep the
  punctuation; a mark has no time of its own (lead, 2026-11-18).
- Video (`packages/artboard`): `addNarration(doc, { speech, at, name }) → doc change`, one
  undo step: the Voice clip (WAV data URL) plus word-timed captions.
- Audio (`apps/audio`): Insert speech goes through the existing insert-at-cursor change.
