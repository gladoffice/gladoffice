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
  `NOTICE.md` and in `ASSET-MODIFICATIONS.md`.
- **Quantisation:** q4 (int4 weight-only, 47 MB raw, 42 MB Brotli; owner, 2026-11-18, after
  listening to the samples made by `tools/tts/model/`). Only q4 is shipped; q8 and q8w stay
  outside the repository for reference.
- **Voices** (delegated to the lead by the owner, 2026-11-18; `packages/tts/src/voices.ts`):
  - Chinese, eight of v1.1-zh's 100: women `zf_044` (the default), `zf_040`, `zf_043`,
    `zf_072`; men `zm_095`, `zm_033`, `zm_025`, `zm_096`. Every voice read five sentences on
    the q4 model and was screened by proxies: no clipping or non-finite samples, length
    within 10 % of the median, no token longer than 24 frames, a rough tone score (each
    syllable's pitch shape against its tone digit) at least the gender's median, and the
    pitch median in the gender's usual range; the picks spread over that range so the voices
    sound different, and the default has the best tone score (0.91). Numbers per voice in
    `tools/tts/model/README.md`.
  - English: `af_maple` (the default), `af_sol`, `bf_vale` (British), and `am_adam`, a Kokoro
    v1.0 voice (Apache-2.0, same file format) used on the v1.1-zh model, since v1.1-zh has no
    English man's voice: its length is within 5 % of `af_maple`'s for the same phonemes, its
    per-token durations correlate 0.97, its pitch is 119 Hz and nothing clips. The owner
    included it in Alpha (2026-11-19); `am_michael` and `bm_george` measured worse. Only its
    style vector is shipped (`voices/am_adam.bin`, about 0.5 MB, downloaded when first used).
  - Each voice is its own file (about 0.5 MB), downloaded the first time it is used (in a
    browser; the desktop app carries them all, 6). Twelve voices in all: eight Chinese,
    four English. A thirteenth, `robot`, is made by code alone and speaks both (12).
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
  token, accurate to one frame. Punctuation and spaces belong to no word. Times are whole
  samples over the rate, so a word never ends past the audio (test: `a word's end never
passes the end of the audio before and with it`).
- Output: mono 24 kHz float PCM; WAV (16-bit) through the existing WAV writer
  (`@gladoffice/audio-core`, never a new one), written where the model runs (the speech
  worker, or Node) and handed over as `SpeechResult.wav`: the Audio editor opens with that
  writer, and a second importer on the page would cut it into a request of its own in the
  Audio editor's first open (`src/whole.ts`); word times `{ t0, t1, text }[]` in
  seconds; subtitle files through the video subtitle module (5).
- Loudness (owner decision, 2026-11-28): each line is normalised by its loudness, not by its
  peak: its integrated loudness (ITU-R BS.1770-4, K-weighted and gated, the meter of
  `@gladoffice/audio-core`) is brought to −16 LUFS by one gain, measured as the Video mix
  plays it: the mono line on both channels (`export/video/audio-mix.ts` copies a mono sound
  to left and right, which reads 3 LU louder than its one channel), so the line's own channel
  reads −19 LUFS; the gain is lowered where the line's true peak (BS.1770-4 Annex 2, the same
  package) would pass −1 dBTP, so a peaky line is a little quieter, never clipped. A line the
  meter cannot read (silent, or shorter than its 0.4 s block) is left as the model made it. Leading and trailing silence longer than
  150 ms is trimmed (the model leaves about 0.75 s); word times move with the trim. A line
  is one request's whole speech (a `speakAll` result: the Voice lane's line, the Audio
  editor's insert, the `tts` op and command); lines made by separate requests, of any length
  or voice, measure −16 LUFS within 0.1 LU unless the true-peak ceiling held one back.

- **As built (runtime, 2026-11-18):** `phonemize(text, lang, g2p)` takes the two G2Ps with
  their data bound (`{ zh: (text, en) => zhG2P(text, zhData, en), en: (text) =>
enG2P(text, enData) }`); in English text a run of Han characters and CJK marks, with the
  digits attached to it (a year written in digits before its Han suffix), goes to the Chinese G2P. `tokenizeWords(words)` reads
  exactly `phonemeString(words)` and keeps each word's token span (joins belong to no word).
  Chunks are one sentence each (so the first is heard soon); a sentence over 510 tokens is
  cut at clause marks, then between words, packing as many as fit. Levelling has two steps
  (the first as Piper does per sentence): each chunk has the silence beyond 150 ms trimmed at
  either end and is brought to −16 LUFS by the loudness of its sound (the stretch between
  the trims, so the kept silence does not count), true peak at most −1 dBTP, so a streamed
  chunk (the dialog's Preview) is at speech level; then the joined result, which `speakWhole`
  makes, is measured again and one more gain brings the whole line to −16 LUFS under the same
  ceiling (`src/loudness.ts`: `speechGain(audio, rate)`, the linear gain, measured with the
  audio on both channels, 1 when the meter cannot read it). A voice file is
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
- **Our own polyphone readings** (`polyphones.ts`, 2026-12-31): the pinned data reads a
  character that stands alone in one way only, so it misread about one in five sentences written
  to test the 48 most frequent polyphones. Two additions, both our own (no outside word list),
  mend it for the pack's data and the robot voice's small data alike:
  - `POLYPHONE_WORDS`: about 200 words the data lacks or reads otherwise, also added to the
    segmentation dictionary.
  - `RULES`: for a character no word of the phrase data decides, patterns on up to eight
    characters on either side and the first letter of a part-of-speech tag, first match wins:
    huan2 before the person or thing given back, hang2 after a numeral or zhe, na and yi, dei3
    after a pronoun or adverb and de5 after a verb, di4 after a measure word or before a verb
    "to be", and so on. A character without a match keeps the data's reading. The tags are
    jieba's and often wrong for single characters (cai2 "cut" and fei1 "fly" are nouns there), so
    a rule may rest on a tag only where a wrong one falls back to the data's reading.
  - The de, di of a word whose data says di4 or de2 (mudi, caodi, huode) keeps it; misaki makes
    every word-final de, di and de neutral.
  - Limits: no model, about 150 lines, under 30 KB compressed (6 KB as built), the same speed.
  - Still open: a reading that only the sense tells (`youshi cha`, "sometimes bad" or "a time
    difference"), and rare uses outside the rules.
- **Traditional Chinese** (`traditional.ts`, 2026-12-31): the dictionaries are Simplified, so a
  Traditional text is looked up in Simplified characters, one for one. Offsets do not move, and
  words, word times and captions keep the characters as written.
  - The table (`traditional.json`, 2,389 characters, 10 KB gzipped, part of the G2P's code) is
    OpenCC's, cut to the characters whose Simplified form the pack's dictionary uses
    (`tools/tts/zh/traditional.mjs`). Compatibility characters (from U+F900) are normalised first.
  - Five characters that Simplified text has too (zhu4 "to write", qian2, zhi3 the musical note,
    liao4, jie4) are decided by the word. The segmentation sees the dictionary's words with either
    form, so a word that Simplified writes with zhe or gan1 wins only where it fits the
    whole sentence: mingzhu|chongxin, "famous work, again", not ming|zhuozhong|xin.
  - One that no word decides: zhu4 stays, but after a verb of the list `VERBS` it is the particle
    zhe; the other four become the Simplified form (gan1, zheng1, liao3, jie4).
  - A Traditional character with one reading whose Simplified form has several (fa1 and fa4, zang1
    and zang4, the measure word zhi1) sets the reading itself (`READINGS`).
  - Only a text that shows it is Traditional is converted: it has a character of the table, or one
    of the five in a word that Simplified writes otherwise ("biscuit", "dry ice"). The table
    leaves out what Simplified words and names use (Nezha, panghuang). A Simplified text is looked
    up exactly as written.
  - Limits: about 60 lines, 15 KB compressed, the same speed. Still open: the particle zhe after
    a rarer verb reads zhu4.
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
- **Polyphone tests** (`tests/g2p-zh-polyphones.test.ts`): 597 sentences of our own, each with the
  expected reading of one character. The readings were tuned on every other sentence; the other
  half was only counted: 224 of 295 right before, 291 after (tuned half: 240 and 301 of 302).
  Tests: `reads the tuned half, but for what is named here`, `reads at least 291 of the 295
sentences of the other half`, `a rule leaves its neighbours alone`, `a Traditional text gets the
words and rules of the Simplified one`, `a Traditional text keeps its own characters and places
in the words`, `a Simplified text is looked up as it is written`. The other half converted to
  Traditional with OpenCC: 200 of 295 right before, 290 after.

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
  - Office), then a rule-based letter-to-sound pass with default stress.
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

- Subtitle writers stay in one module, `@gladoffice/subtitles-core`
  (`packages/subtitles-core/src/cues.ts`): it gains
  an **ASS** writer (Advanced SubStation Alpha, with per-word karaoke timing `{\k}` from the
  word times) beside SRT and VTT. Tests: `writes an ASS file with a karaoke tag per word`,
  `ASS times round to centiseconds and never overlap` (`packages/subtitles-core/tests/cues.test.ts`).
  The words are timed inside the cue's own text, which keeps its punctuation, spaces and line
  breaks (2026-12-31): `karaoke tags keep the cue's own text: its punctuation, spaces and line
breaks` (same file).
- Words are grouped into cues of at most about 42 characters (English) or 20 characters
  (Chinese), breaking at sentence and clause marks first, each cue at least 200 ms.
- A caption cue may carry `words?: { t0, t1, text }[]` (ms on the video's clock, the
  video-gaps line's item 7 field, `docs/spec/video.md` 10, Word-timed captions), and the
  words made here keep its rules, so the captions keep them (`fitCues` drops a table that
  breaks one): a word starts no earlier than the word before ends; a word left without
  time (all its tokens zero frames) joins the next word's text (the last one the word
  before); a cue that would end within 200 ms of its start joins the next, so cues never
  overlap. Tests: `cues from speech never overlap and their words keep the caption word
rules` (subtitles-core), `keep every cue and its word times through fitCues`
  (`packages/artboard/src/video/subtitles.test.ts`).

- **As built:** `wordsToCues(words, lang, at = 0)` and `writeAss(cues, { width, height })` in
  `@gladoffice/subtitles-core` (pure); artboard's `video/subtitles.ts`
  `captionsFile(doc, 'ass')` writes a document's captions with it. Every sentence end cuts a
  cue; a cue that would grow past its length is cut after its last clause mark, else before
  the word; words are joined with a space except next to Chinese or Japanese. ASS: white
  text, the unsung part grey, a dark outline, bottom centre, size 5 % of the short side;
  `{\k}` per word with the gaps between words as their own `{\k}`. A cue's `words` move with
  it (`setCue`) and are dropped when its text is edited.

## 6. Files on use

- Nothing is downloaded or bundled for any editor's first open; `node
tools/check-web-build.mjs` passes with unchanged budgets.
- The model (q4), the twelve voices and the G2P data live in a packed folder,
  `packages/tts/files/`, group `tts` (`tools/packs`, optional: published, but the push tier's
  web build does not fetch it), fetched by `bun run assets:fetch`.
- The build copies them into `tts/<hash>/` (named by their content), cut into pieces of
  16 MiB before packing, each packed as a gzip stream of its own (the host serves at most 25 MiB a file and
  does not compress unknown types), listed in `files.json`. The worker unpacks each piece
  (`DecompressionStream`) unless the host already did (`Content-Encoding: gzip`, as vite
  preview sends for `.gz`; the converter's pieces work the same way), joins them, and counts
  the bytes for its progress bar. A piece whose bytes as served differ from the size
  `files.json` gives for it (damaged storage, a proxy that rewrote it) fails the load and is
  dropped from the cache, so Retry downloads it again instead of reading the same damaged
  piece (architecture.md, Heavy files on use). Acceptance
  (`packages/heavy-files/tests/download.test.ts`): `joins gzipped pieces and decompresses
them, counting the bytes downloaded`, `takes a piece the host already unpacked
(Content-Encoding: gzip) as it is`, `a piece whose size differs from files.json fails`.
- **One mechanism:** the cut-out's download, piece list and onnxruntime loader are
  generalised into one shared export used by both the cut-out and speech, and the
  onnxruntime-web runtime files are served once for both. `bun run check:duplicates`
  passes.
- The service worker keeps the files in a cache that is not versioned
  (`gladoffice-tts`), cache first, and drops another release's folder; `_headers` gives
  them a year's immutable caching (as `/cutout/*`).
- **First use:** a dialog says what will be downloaded and its size, with a progress bar
  and Cancel; Cancel stops the download and keeps nothing partial; a failed download says
  so and offers Retry. End to end (`e2e/web/tts-download.spec.ts`): `Cancel during the speech
download keeps the dialog as it was`, `a failed download › says so, and Retry downloads and
finishes` (offline; Firefox runs it without the service worker, which Playwright's offline
  does not reach there: docs/testing/e2e.md, Firefox under Playwright).
- **The desktop app** (and the mobile app, mobile.md) carries the speech files and the runtime
  in its embedded build (desktop.md, What the app carries) and no service worker keeps
  them, so nothing downloads there:
  `availability()` answers `ready` whenever the build has the files (`filesInApp`,
  `@gladoffice/heavy-files/in-app`), the client passes no progress to `onDownload`, the
  dialog never shows the download notice or "Downloading…", and the agent's `tts` op (9) is
  never refused for a download. Acceptance (`packages/tts/tests/client.test.ts`): `on the web
the first use reports its download size until the model is stored`, `in the desktop app the
speech files are built in: ready, and loading them shows no download`, `a file list that
cannot be fetched is a failed download, not a build without speech`.
- **The speech dialog** (`@gladoffice/tts-ui`, `openSpeechDialog`, 11; Svelte 5, loaded
  only when opened, bringing the shared dialog frame and form styles into its document when that
  document lacks them (`@gladoffice/ui/dialog-frame-styles`: the artboard island loads neither),
  and the editor's kind colour (`--accent`, read from the editor root around `target`, which
  the dialog on the document's body would not inherit there), English strings bundled and the other languages fetched on use, as the
  cut-out's dialog): a native modal `<dialog>` (`@gladoffice/ui/modal`) titled "Generate
  narration" (mode `narration`) or "Insert speech" (mode `insert`), with
  - the **text** (a text area, prefilled from `text`);
  - the **voice**: a native select of `VOICES` grouped by language ("Chinese",
    "English"), Chinese voices numbered by gender ("Woman 2", "Man 1"), English voices by the
    model's own name and gender ("Maple (woman)", "Vale (woman, British)") (`voice-label.ts`),
    then "Robot voice" last and in no group (12); its default is
    the first voice of the text's language (any Han character: Chinese, else English;
    an empty text: the UI language's), and it follows the text until the user picks one;
  - the **speed**: a range from 0.5 to 2 in steps of 0.1, 1 by default, its value shown
    beside it ("1.0×");
  - **Preview** (speaks the text's first sentence, about 200 characters at most, and plays
    it; pressed again while it plays, it stops), **Cancel**, and the primary **Generate**
    (narration) or **Insert** (insert), disabled while the text is empty.
    `speech.availability()` decides the rest: `missing` (only a build without a speech
    folder) shows "Speech is not available in this build." and only Cancel works; when the
    build has one but its file list cannot be fetched (offline, a flaky network),
    `availability()` rejects and the dialog shows "The download failed. Check the connection
    and try again." with **Retry**, which asks again; `download` shows "Speech needs a one-time download of
    {size}." (the size from `bytes`, in MB). In that state Preview and Generate/Insert download
    first: the first one pressed shows the progress bar ("Downloading… 42%") under the
    controls, then generates; there is no separate Download button, so the person decides
    once and gets what they asked for (decision of the E2 worker; no API change). While it
    downloads or generates, the dialog shows its step at once (the busy state painted with
    `nextPaint()` before the work starts: "Downloading… {percent}%", "Generating speech…"),
    disables the controls but the step's own **Cancel**, and Cancel aborts the signal: the
    engine stops at once and keeps nothing partial, the dialog stays open as it was. A failure
    shows "The download failed. Check the connection and try again." (while downloading) or
    "Speech could not be made." with **Retry**, which runs the same action again. On success
    the dialog closes and resolves with `{ speech, text, voice, speed, speechLang }`; Cancel,
    Escape, the close button or the `signal` resolve `null`.
    Acceptance (`packages/tts-ui/tests/dialog.test.ts`): `a build without speech files says
so and offers only Cancel`, `the first use shows the download size`, `generating
downloads first with a progress bar, then resolves the speech`, `Cancel during the
download stops it and keeps the dialog as it was`, `a failed download says so and Retry
tries again`, `a file list that cannot be fetched says the download failed and Retry asks
again`, `the default voice follows the text's language until one is picked`,
    `Preview speaks and plays the first sentence only`, `generating shows its step at once and
Cancel stops it`, `Cancel and Escape resolve null`; (`packages/tts-ui/tests/open.test.ts`)
    `openSpeechDialog mounts on use and resolves when the dialog closes`, `an aborted signal
closes the dialog with null`.
- **About** includes the speech files in the offline-files line and Remove deletes them.

- **As built (2026-11-18):** the shared mechanism is `@gladoffice/heavy-files`
  (architecture.md, Heavy files on use); the folders are declared in
  `apps/web/config/heavy-files.ts`. `tts/<hash>/` holds, each gzipped and cut into pieces of
  16 MiB before packing: `model.onnx.gz` (`model.onnx.0.gz`, `model.onnx.1.gz`, …), `voices/<id>.bin.gz`,
  `zh/dict.txt.gz`, `zh/phrases.txt.gz`, `zh/chars.txt.gz`, `en/lexicon.txt.gz` and
  `files.json`. Notes and licences in `packages/tts/files/` are not served; they go to the
  third-party notices (`tools/gen-web-notices.mjs`, which needs a full licence text there
  when the model is present). The runtime is the shared `ort/<hash>/` (WebAssembly only for
  speech: the POC found WebGPU no faster for this model); in the desktop app the native ONNX
  Runtime first, WebAssembly when it cannot open the model (native-compute.md, ONNX Runtime,
  The page's side). First use downloads the model, the
  G2P data and the runtime (progress counted on the compressed bytes); each voice is its own
  file (`voices/<id>.bin.gz`, about 0.5 MB) fetched when that voice is first used and kept
  like the other speech files; `availability()` counts one voice in the first-use size. Cancel during the first download aborts every request and deletes what
  the service worker stored of the folder (`forgetStored`). The service worker's own request
  for a piece follows the page's (`event.request.signal`): without that it finished each piece
  after Cancel and stored it after `forgetStored` ran, so an offline retry opened the model
  from the cache (Firefox E2E, 2026-11-23). A piece that arrived whole before Cancel can
  still be waiting for its cache write when `forgetStored` runs, so the service worker also
  treats a heavy folder's requests in flight together as one download: when the page cancels
  it, the worker deletes every piece that download wrote once its last request has settled,
  and a request after Cancel starts a download of its own. The speech worker answers a
  cancelled first download only after `forgetStored` has finished, so a Retry queued behind it
  never downloads while the old files go. Speech files are not in the
  Install dialog's full offline plan.
- **Worker protocol** (`src/protocol.ts`): `speak { id, request, folder, ort }` →
  `progress { loaded, total }` (first use), `chunk { chunk }` (audio transferred), `done`, or
  `error { message }` (`AbortError` after Cancel); `cancel { id }` stops a queued or running
  request at once. The model opens once per worker and is kept; a failed open is forgotten.
  The client (`src/client.ts`) keeps one worker for the page and never terminates it on
  Cancel. `availability()` reads `files.json`: `ready` when the model's first piece is in the
  cache, or always in the desktop app (above). The Node entry (`src/node.ts`) runs the same `speakOpened` on onnxruntime-web's own
  Node build (its WebAssembly), reading the speech files' folder directly, with no new
  dependency. `nodeSpeech(dir?)` makes one engine, one model session, for `dir`; its default
  is `files/` beside `src/`, which is right only where the sources run (tests), so a bundle
  passes its folder (9).

## 7. Video editor: Voice lane

- The Voice lane's menu gains **Generate narration from text…**: a dialog with the text,
  the voice (the twelve voices, by language), the speed (0.5 to 2, absent 1) and **Preview**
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
  `@gladoffice/subtitles-core`, with `words` in ms) are added. The caller asks first when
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

- **Insert speech…** (in Edit, after a separator below the edit rows and above the labels'
  rows, Add label and Export labels, audio.md, Labels; lead, 2026-11-19: a menu of its own
  widened the menus group so that at 390 px the Edit and Effects menus folded into More,
  `e2e/web/toolbar-family.spec.ts`): opens the dialog in mode `insert` (the module imported on click; nothing
  of `@gladoffice/tts-ui` or `@gladoffice/tts/client` in the editor's first-open bundle,
  `node tools/check-web-build.mjs`), prefilled with nothing. Its result goes in through the
  `tts` op (9) with the speech already made: resampled to the document's rate, a mono clip
  heard on every channel, at the cursor (the playhead while playing) on the selected track,
  what follows moving later, the clip selected; a document without tracks gets a new track
  named "Speech". One undo step, as `insertSound`. Disabled while a command runs.
  Acceptance (`apps/audio/tests/speech.test.ts`): `insert speech puts the speech in at the
cursor as one undo step`, `insert speech resamples to the document's rate`, `cancelling
the dialog changes nothing`, `insert speech loads the dialog on use only`; E2E
  (`e2e/web/tts-insert-speech.spec.ts`): `insert speech adds speech at the cursor`.

## 9. Agent op `tts`

- **Audio** (`packages/audio-core/src/ops.ts`, group `edit`): `tts { text, voice?, speed?,
lang?, track?, at?, name? }` speaks `text` and inserts it as `insertSound` inserts a
  sound (at `at`, default the cursor; a document without tracks gets a track named `name`,
  default "Speech"); `voice` is a voice id (the schema lists them; another is refused), `speed` 0.5 to 2,
  `lang` `zh` or `en` (default: from the text). The speech is made before the batch runs by
  the host's `speak` (`AudioOpEnv.speak`): in the app `@gladoffice/tts/client` (loaded with
  the first `tts` op; each chunk made is reported as the call's progress, agent-rpc.md, Long
  calls: `a long speech reports each chunk to the run, so the call does not time out`), in the CLI and MCP `@gladoffice/tts/node`; a batch is still one undo
  step or nothing. Its summary line gives the clip's span and the word times on the
  document's clock. In the app the agent never starts the first-use download: when the
  files are not stored, the op is refused with "the speech files are not downloaded: Insert
  speech… downloads them once" (`missing`: "speech is not available in this build"; a file
  list that cannot be fetched: "the speech files could not be downloaded: check the
  connection and try again"), so the
  person decides about the download in the dialog (decision of the E2 worker). In the
  desktop app the files are always there (6), so this refusal never happens. Each of the three
  refusals ends by naming the other way, "use voice robot" (12); the voice never changes by itself.
- **Video** (the video op group, `packages/artboard/src/agent/video-speech.ts`, in the app
  and in `design apply`): `tts { text, voice?, speed?, lang?, at? }` is the Voice lane action
  of 7: `addNarration` at `at` ms (default 0; the agent's ops do not see the timeline's
  playhead) with captions from `wordsToCues`, replacing the captions it overlaps (no
  confirmation: the agent's run is undone as a whole). The speech is made before the batch
  runs, as a music piece is for `addAudioClip`: in the app by
  `@gladoffice/tts-ui/agent-speech` (`video-host.ts`, the same refusal before the download
  as for audio), in the CLI by the Node engine. Acceptance
  (`packages/artboard/src/agent/video-speech.test.ts`): `tts puts the speech on the Voice
lane with word-timed captions`, `tts without the speech made is refused and a design
refuses it`.
- **CLI and MCP**: `gladoffice tts --text <text> --out <file.wav> [--voice id] [--speed n]
[--lang zh|en] [--captions <file.srt|vtt|ass>] [--force]` (MCP tool `tts`, the same
  fields) writes a 16-bit WAV (24 kHz mono) and, with `--captions`, the captions in the
  format of its extension (`wordsToCues` and the subtitle writers of 5); `detail` gives the
  length, the voice, the language and the word times `{ t0, t1, text }` in seconds. `audio
apply` takes the `tts` op as above. Without the speech files both say so (`reason:
unsupported`), and that voice `robot` needs none (12). In tests the engine is stubbed.
- **Where the CLI finds the speech files** (`speechFilesDir` in `packages/cli/src/resources.ts`):
  the folder `GLADOFFICE_TTS_DIR` names, else the checkout's `packages/tts/files/`, found from
  the package root so the sources (tests) and the bundle's `dist/` agree; outside a checkout
  there is no default. The npm package does not carry them (about 58 MB, as it carries no music
  library), so an installed CLI needs `GLADOFFICE_TTS_DIR`. The CLI hands that folder to
  `nodeSpeech(dir)`; it never relies on the Node entry's own default (6).
- **One engine per folder:** the CLI keeps the engine it made for a folder for the rest of the
  process, so a batch of `tts` ops, or a long MCP session, opens the model once; a session per
  op is never freed and ends in `std::bad_alloc` after a few ops.
- **The runtime beside the bundle:** onnxruntime-web's Node build loads
  `ort-wasm-simd-threaded.mjs` and `.wasm` from the folder of the chunk that holds it, so
  `packages/cli/build.mjs` copies both from the package into `dist/` (MIT, Microsoft; named in
  `dist/THIRD-PARTY-LICENSES.txt` with the package).
- The agent skill (`skills/gladoffice/audio.md`) lists the command, the MCP tool and the audio
  op (`metadata.version` bumped); `apps/web/public/agents.md` describes the `.glad` format and lists no ops.
- Acceptance: `packages/audio-core/tests/ops-tts.test.ts`: `tts inserts the speech at the
cursor as one undo step`, `tts without a speech engine is refused and changes nothing`,
  `tts on a document without tracks makes a Speech track`; `apps/audio/tests/agent.test.ts`:
  `audio_apply speaks text through the editor's undo`, `audio_apply tts is refused before
the speech download`; `packages/cli/tests/tts.test.ts`: `tts writes a WAV and returns
word times`, `tts writes SRT, VTT and ASS captions`, `tts refuses an unknown voice`,
  `without speech files tts says so`, `audio_apply inserts speech`, `the tts tool is called
through the MCP server`, `repeated tts calls open one engine per speech folder`;
  `packages/cli/tests/speech-files.test.ts`: `the speech files are found from the sources and
from the bundle`, `GLADOFFICE_TTS_DIR wins and an install outside a checkout has no default`;
  `packages/cli/tests/dist.test.ts`: `the bundle carries onnxruntime's WebAssembly runtime beside
its chunks`, `the built bundle speaks with the real model` (skipped without the speech files:
  one `tts`, then twelve `tts` ops in one `audio apply` with `GLADOFFICE_TTS_DIR` set).

## 10. Acceptance

- `tests/tokenize.test.ts`: `maps phonemes to the model's ids and pads both ends`,
  `refuses more than 510 tokens`.
- `tests/chunk.test.ts`: `splits at sentence ends and keeps every chunk under the token
limit`, `never cuts inside a word`.
- `tests/timing.test.ts`: `word times follow the token durations within one frame`,
  `word times move with the trimmed silence`.
- `tests/synth.test.ts`: `streams chunk after chunk`, `stops at once on Cancel`.
- `tests/loudness.test.ts`: `a line is brought to -16 LUFS`, `a peaky line gets less gain so
its true peak stays at most -1 dBTP`, `a silent or too short line is left as it is`, `lines
of different length and level agree within 0.1 LU`; `tests/synth.test.ts`: `a chunk is
levelled by the loudness of its sound, silence kept at the ends excluded`, `the joined
line is normalised as a whole` (`speakWhole`).
- `tests/g2p-zh.test.ts`, `tests/g2p-en.test.ts`: the golden sets (3, 4).
- `apps/web/tests/service-worker-cache.test.ts`: `keeps speech files across releases and
drops another release's folder`, `stores nothing of a speech file whose request the page
cancelled`, `a cancelled download drops a piece whose cache write was still pending`;
  `tests/protocol.test.ts`: `a request after a cancelled first download waits until what was
stored is forgotten`; `apps/web/tests/offline-files.test.ts`: `measures and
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
- `@gladoffice/tts/node`: `nodeSpeech(dir?)`, a `SpeechEngine` for the CLI and MCP reading the speech files in `dir` (default: `files/` beside `src/`); one engine is one model session.
- `@gladoffice/tts-ui`: `openSpeechDialog({ mode: 'narration' | 'insert', lang, text?, target?,
signal? }) → Promise<{ speech, text, voice, speed, speechLang } | null>`; the dialog holds
  the first-use download (size, progress, Cancel, Retry). Loaded only when opened.
- Subtitles (`@gladoffice/subtitles-core`): `writeSrt`, `writeVtt`, `writeAss`
  (cues with optional `words`), `wordsToCues(words, lang, at = 0)` (ms cues with `words` in ms);
  artboard's `video/subtitles.ts` `captionsFile(doc, 'srt' | 'vtt' | 'ass')`.
- A `WordTime`'s text carries the marks after the word ("there."), so captions keep the
  punctuation; a mark has no time of its own (lead, 2026-11-18).
- Video (`packages/artboard`): `addNarration(doc, { speech, at, name }) → doc change`, one
  undo step: the Voice clip (WAV data URL) plus word-timed captions.
- Audio (`apps/audio`): Insert speech goes through the existing insert-at-cursor change.

## 12. Robot voice (`src/robot/`)

A voice made by code alone (decision 2026-12-31): plainly a machine's, for when the speech
model is not downloaded. Kokoro stays the default everywhere; nothing switches to this voice
by itself.

- **The voice** is `robot` (`ROBOT`, the last of `VOICES`, without `lang`: Chinese and English).
  It needs no model, onnxruntime, voice file or speech folder. The worker's handler and
  `nodeSpeech` send a request for it to `speakRobot` (loaded on use) before they open
  anything. Its output has the form of the model's: 24 kHz mono, sentence after sentence, each
  trimmed and levelled as in 2 (`levelled`), the whole at −16 LUFS, `speed` 0.5 to 2.
- **Sound** (`voice.ts`, `sounds.ts`): formant synthesis after published descriptions (Klatt
  1980 and 1987; the glottal pulse after Fant, Liljencrants and Lin 1985), our own code and
  tables: a glottal pulse and breath through resonators in a row, and shaped noise beside them
  for hisses and bursts. No recording, no eSpeak code or data. The noise has a fixed seed, so
  a text always sounds the same.
- **Lengths and pitch** (`words.ts`): from the phonemes, stress and tones of 3 and 4. Klatt's
  duration rules (1979) for English, a length per tone for Chinese; pitch targets that each
  syllable nears (after Xu's target approximation): a falling line with a rise on stressed
  syllables, the four tones and the light one, a rise at the end of a question. A word's time
  is the length of its own sounds, exact to a sample. A symbol without a sound is passed over.
- **Pronunciation data**, cut from the `tts` pack: for English the one lexicon it shares with the
  robot singer (`@gladoffice/music-core/lexicon-en`, built by `packages/music-core/tools/sing-data.ts`:
  CMUdict's entries for the words the American and British spelling lists have or build, 258 KB
  gzipped); for Chinese `src/robot/data/zh.json` (built by `tools/tts/robot/build.mjs`: jieba's
  common words, pypinyin's readings of the words that do not read as their characters do, and every
  character of the pack by reading, Traditional ones too, 276 KB gzipped). Each has its licence
  inside. They are part of the code: two chunks of the speech worker, loaded on use, so no editor's
  first open grows, and the CLI and the npm package carry them. On the golden sentences of 3 and 4
  they read 8 of 2,446 English words and 11 of 2,315 Chinese syllables otherwise than the pack does,
  mostly rare names. Rare words come from the letter rules or character by character. A text in which
  a voice finds nothing to read is refused, not spoken as an empty clip (`speakWhole`, both voices).
- **The speech dialog** (6): while the model is not stored, the download notice ends with
  "Robot voice needs no download." With this voice chosen there is no notice, no download
  failure and no download, and Preview and Generate work whatever `availability()` says, also
  when its list cannot be fetched. When the dialog finds that the model is not stored it has
  the worker load this voice's chunks (`prepareRobot`), which the service worker keeps: it
  then speaks without a connection. A dialog that opens offline can use it when it has been
  loaded before. A build without speech files shows its message as before.
- Acceptance: `packages/tts/tests/robot.test.ts`: `every English phoneme sounds`, `every
Chinese initial, final and tone sounds`, `k before "ee" bursts lower than t`, `a symbol without
a sound is passed over, and a word without a vowel is spoken`, `word times come from the
lengths of its own sounds`, `the same text sounds the same, and the speed sets its length`,
  `reads English inside Chinese and Chinese inside English`, `every character of a Traditional
Chinese text is spoken`, `the breath after p, t and k follows the burst without a hole`, `a text
with nothing to read is refused`, `speaks in Node without any speech
files`, `an aborted signal stops it between two sentences`; `tests/voices.test.ts`: `the robot
voice is the last, for both languages, and never the default`; `tests/protocol.test.ts`: `the
robot voice is spoken without opening the model`; `tests/client.test.ts`: `the robot voice is
asked of the worker in a build without speech files too`; `packages/tts-ui/tests/dialog.test.ts`:
  `with Robot voice there is no download notice and Generate works at once`, `Robot voice can be
chosen after a failed download and without a connection`; `tests/agent-speech.test.ts`: `a
refusal before the download names the robot voice, which is never refused`;
  `packages/cli/tests/tts.test.ts`: `the robot voice speaks without speech files`.
