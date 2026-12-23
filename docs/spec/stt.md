<!-- SPDX-License-Identifier: Apache-2.0 -->

# Speech to text (on the device)

Speech turned into timed text on the user's device, with no request to anyone else. Beta,
batch 1 (owner decisions, 2026-12-10, "all as recommended" on
`docs/research/beta-plans/speech-to-text.md`): the core package, the Video editor's
**Transcribe speech…**, the agent op `transcribeCaptions`, and the CLI and MCP `transcribe`.
Later: the desktop app's native path, Audio transcript panel, the subtitle editor's Transcribe,
Docs and Notebook dictation, the turbo model.

## 1. Decisions (owner, 2026-12-10)

- **One engine:** OpenAI Whisper (MIT code and weights), with Silero VAD (MIT) cutting the
  silence. SenseVoice and Paraformer stay out (FunASR model licence); Qwen3-ASR is evaluated
  after batch 1. No speaker labels in Beta.
- **Training data:** Whisper's is undisclosed web audio; the owner accepts that note, stated
  on `/licenses`, in `NOTICE.md` and in `ASSET-MODIFICATIONS.md` (as for Places2 and
  LongMaoData).
- **Models:** the web's default is `base`; `small` is offered beside it. The desktop and
  mobile apps carry neither (base and small are 259 MB, over half of an installer's budget):
  they download the chosen one once from our own site, as they do Smart Denoise's
  (desktop.md, What the app carries). Models are never fetched from anyone else.
- **Not an AI control:** transcription runs on the device and sends nothing, so it shows
  without an AI provider (like speech and Remove Background).
- **Chinese script:** Whisper mixes simplified and traditional characters; the result
  follows the UI language (zh-TW: traditional, every other: simplified) through a
  character table made from OpenCC's data (Apache-2.0, `tools/stt/zh-script.mjs`).

## 2. Package `@gladoffice/stt`

Built like `@gladoffice/tts` (no DOM outside its worker and client): our own log-mel, tokenizer,
decoder and alignment over onnxruntime-web (a Worker in the browser, its WebAssembly build in
Node for the CLI and MCP). No other third-party code.

- **Audio in:** mono Float32 at 16 kHz (`toSpeechRate` mixes and resamples any channels and
  rate with `@gladoffice/audio-core`).
- **VAD:** Silero over 512-sample frames (32 ms); speech above 0.5, silence below 0.35;
  speech shorter than 250 ms dropped, silences shorter than 100 ms bridged, 200 ms of padding.
  Speech regions are grouped into windows of at most 30 s, never across a gap longer than
  1.5 s between padded regions (so at most about 1.9 s without speech); a longer region is cut
  at its quietest frame between 20 and 30 s. No speech: an empty transcript; Whisper never
  hears a long silence or background music (it invents text there).
- **Mel:** 80 bins (128 for turbo), 400-sample Hann window, hop 160, as Whisper's
  `log_mel_spectrogram` on one 30 s window.
- **Decoding:** greedy with Whisper's timestamp rules. Auto takes the recording's language
  from its first window of 10 s or more (else its longest); another window of 10 s or more
  uses its own language when that is at least 80 % likely (short or unsure speech is
  misdetected), so a recording may change language; the transcript's language is the one
  spoken longest; a window whose no-speech probability is above 0.6 with an average log
  probability below -1 is dropped; a window whose text repeats (compression ratio above 2.4)
  or whose average log probability is below -1 is decoded again with temperature 0.2, 0.4 …
  1.0 (seeded, so a run is repeatable). A window that does not end in a single timestamp
  (its last segment cut off, or the 224-token limit reached) keeps its segments up to the
  last timestamp pair and is decoded again from there (Whisper's seek). Chinese gets a short
  simplified prompt with punctuation.
- **Word times:** Whisper's own method: the alignment heads' cross-attention over the
  window, normalised, median-filtered (width 7) and aligned by DTW; punctuation joins its
  word.
- **Result:** `Transcript { language, duration, segments: [{ start, end, text, words }] }`,
  ms; words `{ t0, t1, text, p }`. `transcriptCues(transcript)` makes caption cues through
  `wordsToCues` (`@gladoffice/platform/subtitles`), cut at pauses of 1 s and more.
- **Entries:** `.` (pure parts and types), `./client` (the browser's worker, the models from
  `models/<sha>/` and the shared `ort/<hash>/` runtime), `./node` (`nodeTranscriber(dir?)`).

## 3. Model files

`packages/stt/files/` (git-ignored, pack group `stt`): the licences and, each gzipped
(`<name>.gz`), `vocab.tiktoken`, `vad.onnx` and per model `<model>/encoder.onnx`,
`decoder.onnx`, `config.json`. Made by `tools/stt/model/` (pinned sources and SHA-256 in its README): our own
export of the two graphs (the encoder also returns every layer's cross-attention keys and
values; the decoder takes a self-attention cache and returns the last logits, the grown
cache and the alignment heads' attention), then int8 dynamic quantisation.

- **Served** as the other models downloaded on their own (`modelFiles`, architecture.md, Heavy
  files on use): each file at `models/<sha>/stt/<name>` in pieces of at most 20 MiB, listed with
  its pieces' sizes and SHA-256 in the build's `cutout/<hash>/downloads.json` as `stt/<name>`.
  The content is gzipped in the pack, so a build never compresses 259 MB, and the name has no
  `.gz`: a host that announced it as an encoding would make the browser unpack a piece.
- **First use:** `availability(model)` answers `download` with the bytes still to come (the
  pieces not stored and, in a browser, the runtime), `ready`, or `missing` when the build lists
  no such model; it rejects when the list cannot be fetched, which the dialog can retry.
- **Kept** in Cache Storage `gladoffice-models`, each piece checked before it is stored, so a
  cancelled download resumes from the pieces that arrived whole, a damaged piece is downloaded
  again, and transcribing works offline afterwards. Settings counts them as tool files and
  clears them.
- A build without the pack has no model and says so; a deploy refuses to go without a pinned
  pack (`tools/check-web-build/packs.mjs`).

## 4. Video: Transcribe speech

The Captions row's menu gets **Transcribe speech…** after Import subtitles. Its dialog,
loaded on use (`data-captions-transcribe`): Language (Detect automatically, then Whisper's
languages, the UI language's first), Model (Standard: base, Better: small, each with its
download size), Transcribe and Cancel; a first use downloads the model with progress (in
the apps too). The in-app agent never starts that download. The source
is the video's speech mixed as the export mixes it: the Voice lane and the video clips' own
sound, without music and effect sounds (Whisper reads them as words); a video with neither
gives its whole sound. The result replaces the captions after a confirmation when there are
any, one undo step, with word times, so Spoken words and Words to come work at once. Nothing
found: a toast says no speech was heard.

## 5. Agent, CLI and MCP

- **Op** `transcribeCaptions { language?, model? }` on a video document: the video's sound
  transcribed, the captions replaced (one undo step). The host transcribes before the batch
  runs (as `tts`).
- **CLI** `gladoffice transcribe <media> [--out file] [--format srt|vtt|ass|txt|json]
[--lang auto|en|zh…] [--model base|small] [--traditional] [--force]`: WAV and FLAC read
  directly, other sound and video formats through the CLI's audio decoding (a local Chrome);
  model files, gzipped as in the pack, from `GLADOFFICE_STT_DIR` or the checkout's
  `packages/stt/files`; Chinese in
  simplified characters unless `--traditional`. `design apply` runs `transcribeCaptions` on
  a video document.
- **MCP:** `design_apply` takes `transcribeCaptions` (ops cost the tool list nothing). A
  `transcribe` tool for any media file waits for the owner: the tool list is at its 96 KB
  budget (owner decision, 2026-12-03), and the smallest tool definition puts it about
  330 bytes over (measured 2026-12-10, `mcp.test.ts`).

## 6. Acceptance

- `packages/stt/tests/mel.test.ts`: `log-mel matches Whisper's reference values`,
  `mel filters match Whisper's mel_filters.npz`.
- `tokenizer.test.ts`: `encodes and decodes text round trip`, `special tokens follow the
vocabulary size`, `splits words on spaces and on characters for Chinese`.
- `decode.test.ts`: `greedy decoding with timestamp rules makes segments`,
  `drops a window with no speech`, `retries a repeating window with temperature`.
- `align.test.ts`: `DTW follows the diagonal`, `word times from alignment weights`.
- `vad.test.ts`: `speech regions with hysteresis, padding and minimums`,
  `windows of at most 30 seconds`.
- `cues.test.ts`: `cues cut at pauses and sentence ends`, `Chinese follows the UI script`.
- `client.test.ts`: `the first use reports what is still to download until every piece is
stored`, `in the apps the models download from our site and the runtime is there`, `a build
that lists no model says so, and a list that cannot be fetched rejects`.
- `protocol.test.ts`: `a cancelled first download answers AbortError and the next request opens
again`, `a model that failed to open is opened again for the next request`.
- `packages/heavy-files/tests/files.test.ts`: `the dev server answers a model by its name after
the hash, folders included`.
- `model.test.ts` (runs when `files/` holds the models): `transcribes English speech`,
  `transcribes Chinese speech in simplified characters`.
- Video: `CaptionRow-menu.test.ts` `Transcribe speech replaces the captions`; agent
  `transcribeCaptions replaces captions with the transcript`; CLI `transcribe.test.ts`
  `writes SRT from a WAV file`; `design apply` `transcribeCaptions` in
  `design-transcribe.test.ts`.

## 7. Measured (batch 1 proof of concept, reference machine, 20 threads)

See `tools/stt/model/README.md` (Measured).
