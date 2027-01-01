<!-- SPDX-License-Identifier: Apache-2.0 -->

# Speech to text (on the device)

Speech turned into timed text on the user's device, with no request to anyone else. Beta,
batch 1 (owner decisions, 2026-12-10, "all as recommended" on
`docs/research/beta-plans/speech-to-text.md`): the core package, the Video editor's
**Transcribe speech…**, the agent op `transcribeCaptions`, and the CLI and MCP `transcribe`.
The desktop app offers a larger model, Whisper large-v3-turbo, in its native runtime (6, 11). Dictate in Docs (9) and the
transcript in Audio (10) came on 2026-12-31. Later: the subtitle editor's Transcribe. Notebook dictation waits for a notebook editor: notebooks open in a viewer, which has no
cell to write in.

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
  `wordsToCues` (`@gladoffice/subtitles-core`), cut at pauses of 1 s and more. Whisper's pieces
  of Thai, Lao, Burmese and Khmer, often parts of words, are first joined into whole words
  (`Intl.Segmenter`), so no cue is cut inside one.
- **Cancel and failures:** the voice detection and the decoding give the worker's thread back
  regularly, so Cancel stops the work within a run, and the voice detection reports its share of
  the progress. A runtime that failed is never used again: its session is forgotten, and the page
  starts a new worker for the next request. With no request for two and a half minutes (a
  dictation waits two for a voice) the worker ends, and its models' memory with it.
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
loaded on use (`data-transcribe-dialog`; `@gladoffice/tts-ui/transcribe`, which Docs and Audio
open too), only chooses:

- **Sound**, shown when there is a choice: All speech (the Voice lane and the video clips' own
  sound, mixed as the export mixes them, without music and effect sounds, which Whisper reads
  as words; a video with neither gives its whole sound), Voice (the lane alone, when video
  clips sound too), or one clip.
- **Length:** at most an hour of sound files together (`MAX_SOUND`), refused from the files'
  headers with a message before anything is decoded (a FLAC in a video, once it is decoded). A file is decoded whole, by the browser at
  16 kHz, and held in mono: 230 MB an hour, though a decoder may hold an hour of 48 kHz stereo
  (1.4 GB) for a moment. Decoding in pieces, which no shared helper does, would lift the limit.
- **Language:** Detect automatically, then Whisper's languages, the UI language's first.
  Chinese is there twice, in simplified and in traditional characters (`zh-Hans`,
  `zh-Hant`); detected Chinese follows the UI language (1).
- **Model:** Standard (base) or Better (small), each with its download size; in the desktop app
  Best (11), once it is downloaded. When the list of
  models cannot be fetched, the button is Retry.

**Transcribe** closes the dialog. When there are captions to replace, a confirmation comes
first, before the minutes of work: all of them, or for one clip those that show while it
plays (the others stay). The work then runs behind the editor
(`transcribe-job.svelte.ts`), which stays usable: a notice over the canvas
(`data-transcribe-step`) shows the first use's download (in the apps too), then the
transcription, with percent and Cancel. One runs at a time; choosing the row again leads to
its Cancel. Closing the tab asks first (`onBusy`), and closing the editor stops it.

The result goes in as one undo step, with word times, so Spoken words and Words to come work
at once. If the captions, or the sound that was transcribed, changed meanwhile, the notice
asks before it replaces anything. Nothing found: a toast says no speech was heard, and the
captions stay. The in-app agent never starts the download.

## 5. Agent, CLI and MCP

- **Op** `transcribeCaptions { language?, model?, from? }` on a video document: the video's
  sound transcribed, the captions replaced (one undo step). The dialog's choices: `language`
  takes `zh-Hans` and `zh-Hant` too; `from` is `voice` or the id of an audio clip or media
  element, whose transcript replaces only the captions under it; one that makes no sound is
  refused by name, that op alone. When no speech is heard, the captions stay and the record says so
  (`warnings`). The host transcribes before the batch runs (as `tts`).
- **CLI** `gladoffice transcribe <media> [--out file] [--format srt|vtt|ass|txt|json]
[--lang auto|en|zh…] [--model base|small] [--traditional] [--force]`: WAV and FLAC read
  directly, other sound and video formats through the CLI's audio decoding (a local Chrome), at most an
  hour (4, Length);
  model files, gzipped as in the pack, from `GLADOFFICE_STT_DIR` or the checkout's
  `packages/stt/files`; Chinese in
  simplified characters unless `--traditional`. `design apply` runs `transcribeCaptions` on
  a video document.
- **MCP:** `design_apply` takes `transcribeCaptions` (ops cost the tool list nothing). A
  `transcribe` tool for any media file waits for the owner: the tool list is at its 96 KB
  budget (owner decision, 2026-12-03), and the smallest tool definition puts it about
  330 bytes over (measured 2026-12-10, `mcp.test.ts`).

## 6. Desktop: the native runtime

The desktop app's larger model (11) runs in the app's ONNX Runtime
([native-compute.md](native-compute.md), ONNX Runtime), on the processor. Base and small run in
WebAssembly there, as on the web: moving them needs its own measurement (native-compute.md,
Measurement rule). Silero VAD, a small model run thousands of times on 32 ms, always stays in
WebAssembly, where a call costs no crossing.

- **The caches stay in the app.** A token's caches are megabytes: sent to the page and back
  for every token they would cost more than the run. Each run keeps them in its session under
  a name (native-compute.md, Kept values) and only the logits come back. `src/native.ts` does
  it behind the same `WhisperModel` as the web, so decoding, retries and word times are the
  same code.
- **Processor only.** It asks for the `cpu` provider alone. The int8 graphs have not run on
  CUDA, DirectML or Core ML; none is asked for before its text and its speed are measured
  there (`PROVIDERS`, `src/worker.ts`). **Not run: CUDA, DirectML, Core ML.**

## 7. Acceptance

- `packages/stt/tests/mel.test.ts`: `log-mel matches Whisper's reference values`,
  `mel filters match Whisper's mel_filters.npz`.
- `tokenizer.test.ts`: `encodes and decodes text round trip`, `special tokens follow the
vocabulary size`, `splits words on spaces and on characters for Chinese`.
- `decode.test.ts`: `greedy decoding with timestamp rules makes segments`,
  `drops a window with no speech`, `retries a repeating window with temperature`.
- `align.test.ts`: `DTW follows the diagonal`, `word times from alignment weights`.
- `vad.test.ts`: `speech regions with hysteresis, padding and minimums`,
  `windows of at most 30 seconds`, `tells its progress, and hears a Cancel that comes as a
message`.
- `cues.test.ts`: `cues cut at pauses and sentence ends`, `Thai cues are cut between words, never
inside one`, `Chinese follows the UI script`.
- `client.test.ts`: `the first use reports what is still to download until every piece is
stored`, `in the apps the models download from our site and the runtime is there`, `a build
that lists no model says so, and a list that cannot be fetched rejects`, `a worker whose runtime
failed is replaced for the next request`, `a worker whose runtime failed is replaced once a Cancel
ends its last request`.
- `protocol.test.ts`: `a cancelled first download answers AbortError and the next request opens
again`, `a model that failed to open is opened again for the next request`, `a runtime that
failed is opened again for the next request, not after a Cancel`, `a larger model that fails gives
the recording to a smaller one, which the transcript names`, `a larger model that fails with no smaller
one on the device is an error, and nothing downloads`, `a small model that fails is an error`.
- `native.test.ts`: with a stand-in session, the caches stay in the app and each step reads the
  right ones; with the built addon and a recording (`GLADOFFICE_ADDON`,
  `GLADOFFICE_NATIVE_RESOURCES`, `GLADOFFICE_STT_SPEECH`), the native runtime gives the text and
  the times of the WebAssembly one.
- `packages/heavy-files/tests/files.test.ts`: `the dev server answers a model by its name after
the hash, folders included`.
- `model.test.ts` (runs when `files/` holds the models): `transcribes English speech`,
  `transcribes Chinese speech in simplified characters`.
- Video: `CaptionRow-menu.test.ts` `Transcribe speech replaces the captions, one undo step`,
  `Transcribe speech runs behind the editor, and Cancel stops it`, `a video changed while it was
transcribed asks before its captions go in`, `Transcribe speech offers Retry when the models
cannot be checked`, `Transcribe speech says so when its dialog cannot be loaded`; `speech-sound.test.ts` `takes one clip alone, at its place in the video, and
says where it plays`, `tells a moved or replaced clip from an unrelated change`, `refuses more than an hour of files
before it decodes one`, `counts a recording played at two speeds once`, `a Cancel while the lengths
are read is a Cancel, however long the files are`; browser
  (`e2e/web/video-transcribe.spec.ts`) `Transcribe speech runs behind the editor, and Cancel
stops it`, `Transcribe speech replaces the captions with the words of a narration` (skipped
  while the build has no `stt` pack).
- Agent: `transcribeCaptions replaces captions with the transcript`, `transcribeCaptions of one
clip leaves the captions elsewhere`, `transcribeCaptions takes Chinese by its script`, `transcribeCaptions that hears no speech keeps
the captions and says so`; CLI `transcribe.test.ts`
  `writes SRT from a WAV file`, `refuses a sound longer than an hour before it decodes it`; `design apply` `transcribeCaptions` in
  `design-transcribe.test.ts`.

## 8. Measured (batch 1 proof of concept, reference machine, 20 threads)

See `tools/stt/model/README.md` (Measured). Checked 2026-12-24 for its result, not its speed:
`gladoffice transcribe` with base on a real recording of a person (11 s, noisy, 1961) gave every
one of its 22 words right.

## 9. Docs: Dictate

**Home › Voice › Dictate** (`home.dictate`), where Word has it. It opens the dialog of 4 without
Sound, titled Dictate, with **Start**; the language chosen is kept for the next time in this browser
(`gladoffice.docs.dictationLanguage`).

- **First the model, then the microphone.** The download shows in the status bar with its percent;
  only when the model has answered once does the browser ask for the microphone. The status bar then
  says Listening… and the button stays pressed.
- **A phrase at a time** (`packages/tts-ui/src/dictation.ts`). Whisper reads whole recordings, so the
  text comes after each pause of 0.7 s, or in a phrase of 20 s at the next quiet moment, at 28 s at the latest. A stretch without a voice (level
  under 0.01) is thrown away after 5 s and never transcribed. Sound is kept in memory until its
  words are there, and nowhere else.
- **Where the text goes:** after the caret or the selection, where they are by then, never in place
  of a selection; in the body, a header or a text box. A space goes before it where the language
  writes them. Each phrase is one undo step. There are no spoken commands.
- **It ends** with the button, after two minutes without a voice, when the microphone goes away,
  when its tab goes behind another, and when the document is closed or locked. The words said until
  then still come, but into a closed or locked document they go nowhere.
- A microphone that is refused or missing, and a model that fails, say so in a message.
- No agent op, CLI or MCP: it is typing by voice. A recording is `gladoffice transcribe` (5).

Acceptance: `packages/tts-ui/tests/dictation.test.ts` `the model is there before the microphone
opens, and a pause ends a phrase`, `silence is never transcribed, and a forgotten dictation turns the
microphone off`, `speech without a pause is cut within what the model reads at once`, `a failed
transcription turns the microphone off and rejects`, `Stop during the download never opens the
microphone`, `a long phrase is cut at a short quiet, not inside a word`, `a dictation that is dropped
throws away what waits`, `a sound system that does not start turns the microphone off`; `apps/docs/tests/dictation.test.ts` `dictated text goes in after the caret with its
space, each phrase one undo step`, `dictated text never replaces a selection, and has no space where
none belongs`, `Dictate shows its state, keeps the language chosen, and ends with Stop`, `what is
heard after the document was closed or locked goes nowhere`, `Dictate ends when its tab goes behind, and the last words still come`, `a microphone that is blocked says so`;
browser (`e2e/web/dictation.spec.ts`, a made microphone and model) `Dictate writes what is said at
the caret and turns the microphone off`.

## 10. Audio: Transcribe speech

**Edit › Transcribe speech…** (`edit.transcribe`), beside Insert speech…, with the dialog of 4
without Sound. It transcribes the selection, or without one the whole sound, as it is mixed, up to an
hour. The toolbar's status shows the download, then the work, with percent and Cancel. Until then the
sound cannot be edited, by keys as by buttons; if an agent moves it, no label goes in and a message
says the transcription failed.

The transcript is **labels** (audio.md, Labels): each caption-sized piece is a range with its words,
all in one undo step, beside the labels there are. So it needs no panel of its own: a click selects the
words' sound, a cut moves them along, the text can be corrected, the file keeps them, and an
agent reads them with `audio_read`. No speech: a message, and nothing changes. An outside agent does
the same with `gladoffice transcribe` and `addLabel`.

Acceptance: `apps/audio/tests/transcribe.test.ts` `Transcribe speech puts the words of the selection
in as labels, one undo step`, `Transcribe speech that hears no speech says so and changes nothing`,
`Transcribe speech shows its download and stops on Cancel`; browser (`e2e/web/dictation.spec.ts`)
`Transcribe speech in Audio puts the words in as labels`.

## 11. Desktop: the larger model

The desktop app offers Whisper **large-v3-turbo** (int8, all of Whisper's languages) for Transcribe
speech and Dictate (decision 2026-12-31). Size budget: 200 source lines beside the shared part
([desktop.md](desktop.md), Larger AI models), which downloads, keeps and removes it.

- **Choice.** Under Model the dialog of 4 shows the shared offer, with the size, Download and Not
  now. Once it is downloaded, the list of models gets **Best**, chosen then and at every later
  opening unless too little memory is free. Settings › Offline use removes it.
- **Files.** `packages/cutout/larger/turbo/` (pack `larger`), listed as `larger/turbo/<name>.gzip`:
  the two graphs, `config.json` and its own copies of the vocabulary and the VAD model (3 MB), so
  that removing it leaves base and small whole. Each is gzipped; the name does not end in `.gz`,
  which a host may announce as an encoding. No file is over 1 GB.
- **Run.** The same pipeline (2), in the app's runtime (6). The graphs are read and opened one after
  the other, and no copy of them stays beside the sessions: they are over a gigabyte. A recording
  of any length keeps one window's sound and three caches in the app. The model leaves
  memory with its worker (2, Cancel and failures).
- **Cancel** answers at once. A window that is being encoded still finishes in the app, unseen.
- **When it cannot run.** Too little free memory now, a runtime that fails or a file that is gone: a
  smaller model this device already holds, small before base, does the whole recording. The
  transcript names it (`instead`), and Video, Audio and Dictate say so with their result. With none
  here the work stops with the usual message (decision 2026-12-31): a download is never started
  that was not shown. A model that failed is not offered or tried again in that visit.
- **Memory.** It is offered and run with 5 GB free. Measured in Electron with the page, the worker and
  the compute process: 3.2 GB together at the highest sample, and 4.8 GB if every process had its own
  highest at once; 2.0 GB while it waits. An hour of sound rose from 2.5 to 2.7 GB in one process.
- **A short phrase** is encoded once with Auto too: the window the language is found in is not encoded
  again when it is the first. A phrase takes no longer than with small, so Dictate offers it too.
- **Why this model** (measured 2026-12-31, `tools/stt/model/README.md`): on real speech in English,
  Chinese and German it makes a third to two thirds fewer errors than small, in about the same time.
- **The desktop app alone.** The in-app agent's `transcribeCaptions`, the CLI and MCP keep base and small:
  the CLI runs in WebAssembly, where this model is too slow, and downloads nothing.

Acceptance: `client.test.ts` `the larger model can be chosen once it is downloaded`, `the larger model
gets the app’s runtime, and leaves memory when nothing is transcribed for a while`, `a larger model
that fails with no smaller one on the device is not offered again`; `transcribe.test.ts` `Auto encodes a
phrase once, and a window it only listened to twice`; `packages/tts-ui/tests/transcribe-dialog.test.ts`
`Best is chosen at every opening once it is downloaded`, `Standard is chosen when Best is not there, or
has not the memory now`;
`protocol.test.ts` (7); `packages/heavy-files/tests/native-onnx.test.ts` `reads a model given as a reader
when a session opens, and gives its bytes away`; `packages/cutout/tests/larger.test.ts` `every model
of the catalogue is offered from a build that lists its files`; `dictation.test.ts` `a dictation whose larger model fails
goes on with the smaller one, and says so`; Audio and Video `Transcribe speech says when a smaller model did
the work of the larger one`.
