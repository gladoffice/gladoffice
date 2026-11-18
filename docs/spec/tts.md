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
- **Quantisation:** q8 or q4 (weight-only), chosen by the owner after listening to the
  samples (`tools/tts/model/`). Until then the build uses q8.
- **Voices:** four, a woman's and a man's voice for each language. English tries `af_maple`
  first; Kokoro v1.0 is the fallback if the owner rejects it (not now).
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
  digits attached to it ("2026年"), goes to the Chinese G2P. `tokenizeWords(words)` reads
  exactly `phonemeString(words)` and keeps each word's token span (joins belong to no word).
  Chunks are one sentence each (so the first is heard soon); a sentence over 510 tokens is
  cut at clause marks, then between words, packing as many as fit. Levelling is per chunk
  (as Piper does per sentence): silence beyond 150 ms trimmed at either end, then the peak
  at −1 dBFS, so streamed chunks and the joined result sound the same. A voice file is
  float32 [510 × 256]; a chunk of n tokens (pads not counted) uses row min(n, 509). Word
  times are `{ t0, t1, text, start, end }`: seconds in the whole result and the word's
  UTF-16 span in the input (captions show the marks between words). The model's outputs:
  `waveform` (float32 [samples]) and `duration` (int64 [n], frames of 600 samples, pads
  included; samples = Σ duration × 600 exactly), as the onnx-community export has them.

## 3. Chinese G2P (`src/g2p/zh/`)

- **Segmentation:** maximum-probability path over the DAG of the trimmed jieba dictionary
  (log frequencies), as jieba's default mode without HMM for unknown words.
- **Pinyin:** a word's reading from the phrase data; otherwise each character's most
  common reading. Polyphones are decided by the word (银行 háng, 行走 xíng).
- **Tone sandhi:** third-tone sandhi (3-3 → 2-3, in words and across short word groups as
  misaki's rule does), 一 (yī before a pause, at the end and in ordinals and numbers
  such as 十一月 and 第一; yí before a fourth tone; yì before other tones), 不 (bú before a
  fourth tone), neutral tones of reduplicated and suffix syllables (们, 的, 了, 子 in words,
  吗, 呢, 吧). 十一月 reads shí yī yuè (the POC's misaki rule wrongly gave yí).
- **Numbers:** years read digit by digit (2026年 → 二零二六年), cardinals (15 → 十五,
  10086 → 一万零八十六), decimals (3.14 → 三点一四), percentages (42.5% → 百分之四十二点五),
  dates (2026年11月18日, 2026-11-18, 11/18), times (14:05 → 十四点零五分), money (¥12.50 →
  十二元五角, $3 → 三美元), phone-like digit strings digit by digit, 2 as 两 before
  measure words where usual (两个).
- **Mixed text:** Latin-script words and numbers inside Chinese go to the English G2P
  (4) and are joined as misaki does.
- **Output:** misaki `ZHG2P(version="1.1")`'s scheme, the zhuyin and tone-digit tokens
  Kokoro v1.1 was trained on (for example `ㄏ万1应2/ㄕ十3用4`); `/` between words.
- **Data** (in the `tts` pack, 6): the trimmed jieba dictionary, the phrase readings and the
  character readings, built by `tools/tts/zh/` from pinned upstream versions (licence files
  checked and recorded). Loaded once per worker.
- **Golden tests** (`tests/g2p-zh.test.ts`): about 300 sentences covering polyphones,
  sandhi, numbers, dates, money and mixed text. The expected outputs are generated at
  development time by misaki with the same data (pypinyin default, not `large_pinyin`;
  `tools/tts/zh/golden.py`) and checked by hand; every case where we differ on purpose
  (十一月 and other misaki rule errors) is listed in the test with its reason.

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

## 5. Captions with word timing

- Subtitle writers stay in one module, `packages/artboard/src/video/subtitles.ts`: it gains
  an **ASS** writer (Advanced SubStation Alpha, with per-word karaoke timing `{\k}` from the
  word times) beside SRT and VTT. Tests: `writes an ASS file with a karaoke tag per word`,
  `ASS times round to centiseconds and never overlap`.
- Words are grouped into cues of at most about 42 characters (English) or 20 characters
  (Chinese), breaking at sentence and clause marks first, each cue at least 200 ms.
- A caption cue may carry `words?: { t0, t1, text }[]` (ms on the cue's clock, the
  video-gaps line's item 7 field; added minimally here if that line has not landed).

- **As built:** `wordsToCues(text, words, lang, at)` (`@gladoffice/tts`, `src/cues.ts`, pure)
  makes `{ start, end, text, words }` cues in ms on the video's clock (`at` is where the
  speech starts); every sentence end cuts a cue; a cue that would grow past its length is
  cut after its last clause mark, else before the word. The ASS writer is `writeAss(cues,
  { width, height })` in `subtitles.ts`; `captionsFile(doc, 'ass')` writes it.

## 6. Files on use

- Nothing is downloaded or bundled for any editor's first open; `node
  tools/check-web-build.mjs` passes with unchanged budgets.
- The model (one variant), the four voices and the G2P data live in a packed folder,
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

## 7. Video editor: Voice lane

- The Voice lane's menu gains **Generate narration from text…**: a dialog with the text,
  the voice (the four voices, by language), the speed (0.5 to 2, absent 1) and **Preview**
  (plays the first sentence). Generate adds one audio clip on the Voice lane at the
  playhead and captions with word timing for its span (replacing captions it overlaps
  after a confirmation), as one undo step.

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
