# Speech to text on the device: Beta plan

2026-12-10. Read-only research; nothing in the repository changed. Inputs: AGENTS.md, TODO.md
(Beta lines 1148 side-car subtitles, 1303 speech-to-text, 1425 bigger desktop models),
docs/spec/video.md section 10 (Captions), docs/spec/tts.md, docs/spec/audio.md,
packages/heavy-files, and `docs/spec/native-compute.md` on `feat/native-int`.

## One-page summary

**Recommendation.** Ship one engine, **OpenAI Whisper** (code and weights MIT, 99 languages,
Chinese included), in a new DOM-free core package `@gladoffice/stt` built like
`@gladoffice/tts`: our own log-mel, tokenizer and greedy decoder over the **onnxruntime-web
runtime already shared in `@gladoffice/heavy-files`** (WebGPU first, WASM fallback), and
over **`native_onnx_run`** in the desktop app (CUDA / DirectML / Core ML, CPU otherwise).
No new runtime, no new third-party library on the web. Add **Silero VAD** (MIT, about 2 MB)
to cut silence (stops Whisper's hallucinations on silence, splits long files, drives live
dictation). Word times come from Whisper's cross-attention (DTW over the alignment heads),
which feed the existing caption word colours (`readColor` / `unreadColor`).

**Models (all from our own origin, downloaded on first use with the size shown, cached by
the service worker in a `gladoffice-stt` cache; the desktop app carries the default one):**

| Tier        | Model                       | Size (int8, approx.)         | Where                  |
| ----------- | --------------------------- | ---------------------------- | ---------------------- |
| Default web | whisper-base (multilingual) | ~80 MB                       | every browser, WASM ok |
| Better web  | whisper-small               | ~250 MB                      | WebGPU browsers        |
| Desktop     | whisper-large-v3-turbo      | ~0.8 GB (q8) / 1.6 GB (fp16) | GPU provider present   |
| Desktop CPU | whisper-small               | ~250 MB                      | no GPU provider        |

Sizes are estimates from the public exports; the PoC measures the real ones.

**Features, in order of value per cost:**

1. **Video: Transcribe to captions** (Captions row menu): the biggest win, since the model,
   drawing, SRT/VTT/ASS and ops already exist (video.md 10).
2. **Audio: Transcript panel** (click a word to seek, export TXT/SRT/VTT, copy to Docs).
3. **Subtitle editor** (already a Beta kind): "Transcribe linked media" in the same core.
4. **CLI/MCP `transcribe`** and agent ops: they come with 1–3 (parity rule).
5. **Docs (and Notebook) dictation**: live mic, VAD-chunked, 1–3 s latency. More UI work,
   more mic edge cases; second batch.
6. Later: speaker labels (diarization), translate-to-English task, Chinese dialect model.

**Rejected or parked:** Parakeet / Canary (CC-BY-4.0, no Chinese), SenseVoice / Paraformer
(FunASR model licence: attribution + "reference and learning purposes" wording, not
MIT/Apache/BSD), Vosk (licence fine but clearly weaker), faster-whisper (Python; its
CTranslate2 would be a second native runtime beside ORT), distil-whisper (MIT but English
only). **Watch list:** Moonshine streaming (MIT, tiny English and Mandarin streaming
models for low-latency dictation) and Qwen3-ASR-0.6B + ForcedAligner (Apache-2.0, strongest
Chinese and 22 dialects, but no official ONNX path yet).

**Owner decisions needed (section 9):** go for Whisper; accept Whisper's undisclosed web
training data (like the Places2 / LongMaoData notes); default web model size; whether the
desktop app bundles a model or downloads it; dictation in batch 1 or 2; diarization at all
(model licences); Chinese output script handling.

**Effort (agent time):** PoC + measurements ~1 day; core package + Video + Audio + CLI/MCP
~3–4 days; subtitle-editor hook ~0.5 day once that editor exists; dictation ~2 days;
diarization ~2 days if approved.

---

## 1. What exists today

- **Captions in the Video editor** (video.md 10): one caption track, `CaptionCue {id,
start, end, text}`, style with `readColor` / `unreadColor` for spoken words, timeline row
  with Import / Export subtitles, burned into the export and written as `.srt`; ops
  `setCaptions`, `addCaption`, `setCaption`, `removeCaption`, `setCaptionStyle`.
- **Subtitle files** in `@gladoffice/platform/subtitles` (SRT, VTT read/write, ASS write
  with karaoke tags from word times). Code & Text and the CLI convert through it.
- **TTS** (`@gladoffice/tts`, tts.md): Kokoro in onnxruntime-web, runs in a Worker and in
  Node (onnxruntime-web's own Node build), emits word times that become captions. This is
  the template for `@gladoffice/stt` (same worker/client split, same heavy-files download,
  same Node entry for the CLI).
- **heavy-files**: content-named folders, 20 MiB pieces, progress and Cancel, one shared
  `ort/<hash>/` runtime, `withBackend` (WebGPU first, WASM when it fails), `filesInApp()`.
- **Native compute** (`feat/native-int`): `ort` + ONNX Runtime 1.28.3 shipped beside the
  app (Windows x64 1.24.4 DirectML build); CUDA when NVIDIA's runtime is installed
  (never bundled), DirectML, Core ML; at most 4 sessions; raw-bytes IPC; the page uses
  `withNativeFallback`. Measured CUDA 40–120× faster than WASM on image models; native CPU
  about as fast as WASM for fp16 models. "speech" (TTS) already uses this path.
- **TODO Beta**: 1303 (speech-to-text, owner confirmed Beta 2026-12-02; coordinator's
  first-batch idea Whisper tiny/base + Silero VAD); 1425 (desktop gets bigger models,
  licences MIT/Apache/BSD/CC0, never CC-BY or non-commercial weights); 1148 (side-car
  subtitle naming, ask the owner before starting); memory note: subtitle editor is a Beta
  kind sharing one subtitle model with the Video captions row.

## 2. Candidates compared

Sources: model cards and licence files (links in section 10). "WebGPU/WASM" and "native"
speed columns are qualitative until the PoC (section 7) measures them on the reference
machine; nothing here is a measured GladOffice number.

| Candidate                                                                                                          | Code licence                             | Weights licence                                                                                                                                                                                                         | Training data                                                         | Sizes                                                                                   | Chinese                                                          | Word times                                                                      | Web (WebGPU/WASM)                                                                                                                               | Native GPU                                                                | Verdict                                                                                                       |
| ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| **Whisper** tiny/base/small/medium/large-v3/large-v3-turbo                                                         | MIT                                      | MIT                                                                                                                                                                                                                     | 680k h (v2) / ~5M h incl. pseudo-labels (v3) of undisclosed web audio | 39M / 74M / 244M / 769M / 1.55B / 809M params                                           | Yes (mixes simplified/traditional; needs a prompt or conversion) | Yes, cross-attention DTW (alignment heads); segment times from timestamp tokens | Yes: ONNX exports exist (`onnx-community/whisper-*`, `_timestamped` variants with attentions); base/small practical on WASM, turbo needs WebGPU | Yes via ORT (CUDA/DirectML/CoreML)                                        | **Pick**                                                                                                      |
| distil-whisper (distil-large-v3/v3.5)                                                                              | MIT                                      | MIT                                                                                                                                                                                                                     | English pseudo-labelled                                               | 756M                                                                                    | **No** (English only)                                            | Yes (same as Whisper)                                                           | WebGPU                                                                                                                                          | ORT                                                                       | Skip: turbo covers it multilingually                                                                          |
| whisper.cpp                                                                                                        | MIT                                      | (Whisper, MIT, GGML)                                                                                                                                                                                                    | —                                                                     | same as Whisper                                                                         | Yes                                                              | Token-level, DTW option                                                         | WASM port (SIMD, threads), README says up to small in the browser                                                                               | CUDA, Vulkan, Metal, Core ML                                              | Fallback only: a second native runtime beside ORT; consider only if ORT Whisper is much slower on desktop CPU |
| faster-whisper / CTranslate2                                                                                       | MIT / MIT                                | Whisper (converted)                                                                                                                                                                                                     | —                                                                     | same                                                                                    | Yes                                                              | Yes                                                                             | No                                                                                                                                              | CUDA, CPU (int8)                                                          | Skip: Python wrapper; CTranslate2 would be a second C++ runtime                                               |
| **Moonshine** (Moonshine Voice)                                                                                    | MIT                                      | **MIT for all streaming models and English tiny/base**; legacy non-streaming non-English (incl. Mandarin base/tiny) under the non-commercial Moonshine Community License                                                | public + web-crawled, see the papers                                  | streaming tiny ~34M, small ~123M, medium ~245M (English); Mandarin: tiny streaming ~34M | Mandarin tiny streaming (CER ~16 % per their table)              | Not documented (medium card says no timestamps)                                 | JS/WASM SDK, ONNX/.ort                                                                                                                          | ORT                                                                       | **Watch** for low-latency dictation (en, zh); not for subtitles (no word times, weaker zh)                    |
| Parakeet TDT 0.6B v2 / v3                                                                                          | Apache-2.0 (NeMo)                        | **CC-BY-4.0**                                                                                                                                                                                                           | NVIDIA Granary etc.                                                   | 0.6B                                                                                    | **No** (v2 English, v3 25 European languages)                    | Yes, very good                                                                  | Community ONNX ports                                                                                                                            | ORT/TensorRT                                                              | Reject: CC-BY needs the owner and no Chinese                                                                  |
| Canary-1b-flash / 1b-v2 / qwen-2.5b                                                                                | Apache-2.0                               | **CC-BY-4.0** (older canary-1b: CC-BY-NC)                                                                                                                                                                               | NVIDIA data                                                           | 0.9–2.5B                                                                                | **No**                                                           | Yes                                                                             | —                                                                                                                                               | NeMo                                                                      | Reject                                                                                                        |
| SenseVoice-Small                                                                                                   | MIT (FunASR code)                        | **FunASR Model Open Source License 1.1**: attribution and model-name retention required; "provided for reference and learning purposes only"; terminates on breach; may be revised                                      | undisclosed (Alibaba, 400k h+)                                        | ~234M                                                                                   | Yes, excellent (zh, yue, en, ja, ko) + emotion/events            | Not in the model; token times via CTC in sherpa-onnx                            | Fast (non-autoregressive), sherpa-onnx WASM                                                                                                     | ORT                                                                       | Reject unless the owner accepts that licence; its wording is not MIT/Apache/BSD                               |
| Paraformer (zh)                                                                                                    | MIT (FunASR)                             | FunASR model licence (as above) for the ModelScope releases                                                                                                                                                             | Alibaba internal                                                      | ~220M                                                                                   | Yes (Mandarin best-in-class), timestamps                         | Yes (character times)                                                           | sherpa-onnx WASM                                                                                                                                | ORT                                                                       | Same as SenseVoice                                                                                            |
| **Qwen3-ASR 0.6B / 1.7B** + Qwen3-ForcedAligner-0.6B                                                               | Apache-2.0                               | **Apache-2.0**                                                                                                                                                                                                          | undisclosed                                                           | 0.6B card says ~0.9B params; 1.7B                                                       | Yes, 30 languages + 22 Chinese dialects                          | Only through the separate ForcedAligner (11 languages, ≤5 min per call)         | No official ONNX/web path; LLM decoder makes WASM impractical                                                                                   | Plausible desktop GPU via an ONNX export we would have to make and verify | **Watch** for the desktop Chinese tier (Beta+ evaluation)                                                     |
| Vosk (Kaldi)                                                                                                       | Apache-2.0                               | Per model; small cn/en models Apache-2.0                                                                                                                                                                                | various                                                               | 40–50 MB small models                                                                   | Yes                                                              | Yes                                                                             | WASM port (vosk-browser)                                                                                                                        | CPU                                                                       | Reject: clearly weaker than Whisper base, older stack                                                         |
| Voxtral Mini (4B realtime, Transcribe 2)                                                                           | Apache-2.0                               | Apache-2.0 (open realtime model)                                                                                                                                                                                        | undisclosed                                                           | 4B                                                                                      | Not confirmed                                                    | Batch model yes (API)                                                           | No                                                                                                                                              | Large GPU only                                                            | Out of scope (size)                                                                                           |
| **Silero VAD**                                                                                                     | MIT                                      | MIT                                                                                                                                                                                                                     | —                                                                     | ~2 MB ONNX                                                                              | language-independent                                             | n/a                                                                             | WASM, tiny                                                                                                                                      | ORT                                                                       | **Pick**                                                                                                      |
| Diarization: pyannote segmentation-3.0 + 3D-Speaker / WeSpeaker embeddings (via our own code, as sherpa-onnx does) | MIT (pyannote), Apache-2.0 (sherpa-onnx) | segmentation-3.0 MIT (gated download on HF; some redistributions say CC-BY-4.0, e.g. from pyannote community-1); 3D-Speaker embeddings Apache-2.0 per ModelScope (verify per file); WeSpeaker VoxCeleb models CC-BY-4.0 | VoxCeleb etc.                                                         | ~6 MB + ~25 MB                                                                          | n/a                                                              | speaker turns                                                                   | WASM ok                                                                                                                                         | ORT                                                                       | **Later**, after a licence check of the exact files                                                           |

Notes that matter for the choice:

- **Licence rule** (AGENTS.md, TODO 1425): MIT/Apache/BSD/CC0 weights only, never CC-BY or
  non-commercial without the owner. Whisper, Silero, Moonshine streaming and Qwen3-ASR pass;
  NVIDIA's models and FunASR's do not.
- **Training data**: Whisper's is undisclosed web audio; the owner already accepted similar
  notes (Places2 for MI-GAN, LongMaoData for Kokoro). Record on `/licenses` and in `NOTICE`.
- **Word times**: needed for captions (one cue per phrase, karaoke colours). Whisper's DTW
  over cross-attention is standard (openai/whisper `word_timestamps`, whisper.cpp,
  transformers.js `return_timestamps: 'word'` with the `_timestamped` exports). transformers.js
  had WebGPU gaps and a v4 regression in timestamps (issues 1358, 1590), one more reason to
  own the small decoder loop instead of taking transformers.js as a dependency.
- **Chinese**: Whisper returns mixed simplified / traditional characters and little
  punctuation. Prompt with a short simplified-Chinese sentence with punctuation and convert
  the result to the user's script (we generate zh-TW from zh-CN with `tools/zh-tw.mjs`; the
  reverse mapping needs a character table, OpenCC's data is Apache-2.0).

## 3. Architecture

- **`packages/stt`** (Apache-2.0, DOM-free core like `packages/tts`; `check:core-env`):
  - `src/audio.ts`: resample to 16 kHz mono (input is `Float32Array` channels the callers
    already decode: the Audio editor's decoder, the Video editor's clip audio; CLI: see risk).
  - `src/mel.ts`: log-mel spectrogram (80 bins; 128 for large-v3/turbo).
  - `src/tokenizer.ts`: Whisper's byte-level BPE (vocabulary file shipped with the model).
  - `src/decode.ts`: greedy decoding with timestamp tokens, temperature fallback on
    compression-ratio / log-prob failure, no-speech threshold, language detection.
  - `src/align.ts`: word times by DTW over the alignment heads' cross-attention.
  - `src/vad.ts`: Silero VAD (512-sample frames), speech segments with padding; long files
    are cut at silences into ≤30 s windows (no mid-word cuts).
  - `src/segment.ts`: words → caption cues (max ~42 characters per line / 2 lines, max
    ~7 s, split at punctuation and pauses; CJK by characters, ~16–20 per line).
  - `src/worker.ts`, `src/client.ts` (browser), `src/node.ts` (CLI/MCP, onnxruntime-web's
    Node build, as `@gladoffice/tts`).
  - Result: `{ language, segments: [{ start, end, text, words: [{ start, end, text, p }] }] }`
    in ms, plus `toCues()` for `@gladoffice/platform/subtitles`.
- **Backends**: `withBackend` (WebGPU → WASM) on the web; `withNativeFallback(native_onnx_run,
wasm)` in the desktop app. Encoder and decoder are two sessions; the 4-session cap holds
  (VAD + encoder + decoder = 3). The decoder loop's many small runs make IPC per token costly:
  measure; if the per-run IPC dominates, run the decoder with KV cache in one native command
  (`native_stt_transcribe`, new command, owner OK as it is our code) or keep the decoder on
  the page and only the encoder native.
- **Model packaging**: `tools/stt/model/` (like `tools/tts/model/`): export provenance,
  SHA-256, quantisation (int8 weights for the web, fp16 for GPU), README with numbers.
  Files served from our own origin through heavy-files (`stt/<hash>/`), one folder per
  model, each downloaded only when chosen. The desktop app carries the default model
  (`filesInApp()`), larger ones downloaded on first use from our domain (needs the owner's
  OK: today desktop "never downloads anything" for native, section 9).
- **One subtitle model**: everything produces `CaptionCue[]` with optional per-word times
  through `@gladoffice/platform/subtitles`; the Video row, the subtitle editor, Audio and the
  CLI share it.

## 4. Features and UI placement (ranked)

1. **Video: Transcribe to captions** (high value, low cost). Captions row menu → **Transcribe
   speech…** (`data-captions-transcribe`); dialog: source (all sound / Voice lane / a chosen
   clip), language (Auto + list), model (shows size; "Download 80 MB" on first use, progress,
   Cancel), Replace or Add where empty. Result: cues with word times, one undo step; the
   existing Spoken words / Words to come colours work at once. Optional "Translate to
   English" (Whisper's own task) as a checkbox. Hidden behind nothing: it is not an AI-
   provider feature (runs on the device), so it shows without an AI provider. The owner may
   still want it under the AI rule (section 9).
2. **Audio: Transcript** (high value, low cost). A **Transcript** button in the Audio
   editor's toolbar opens a side panel: words aligned to the waveform, click a word to seek,
   selection in the transcript selects the time range (cut "um"s later), Export TXT / SRT /
   VTT, **Open in Docs** (new document with time stamps as paragraphs). Recording in the
   Audio editor gets "Transcribe when done".
3. **Subtitle editor** (Beta kind, its own TODO item): toolbar **Transcribe linked media**
   fills an empty cue table, or **Re-time** (forced alignment of existing text against the
   audio, Whisper-based, later). Same dialog component as 1 (`@gladoffice/stt-ui`, loaded
   on click, like `tts-ui`).
4. **Agent, CLI and MCP** (parity, same change as 1–3; section 6).
5. **Docs and Notebook dictation** (medium value, medium cost). A mic button in the Docs
   status bar / Home ribbon (**Dictate**, Word's place) and Notebook's cell toolbar. Live:
   VAD closes an utterance after ~600 ms of silence, Whisper base transcribes it, the text is
   inserted at the caret as one undoable edit per utterance; a grey "listening" line shows
   while speaking. Spoken punctuation commands later. Needs the microphone permission flow
   the Audio recorder already has. Moonshine streaming (MIT) is the candidate if Whisper's
   1–3 s latency feels slow; decide after the PoC.
6. **Meeting notes** (Audio → transcript → the user's own AI provider summarises): only with
   a configured provider, through the existing AI panel; no new UI beyond a prompt preset.
7. **Speaker labels** (diarization): "Speaker 1/2" in Audio transcripts and as cue prefixes.
   After a licence check of the exact model files.

## 5. Web vs desktop

|               | Web                                                                            | Desktop (Tauri)                                                                                   |
| ------------- | ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------- |
| Runtime       | onnxruntime-web (WebGPU, else WASM threads)                                    | native ORT: CUDA (user's NVIDIA runtime), DirectML (Windows), Core ML (macOS), CPU; WASM fallback |
| Default model | whisper-base int8                                                              | whisper-small (CPU) / large-v3-turbo (GPU provider)                                               |
| Linux         | WebGPU in Chromium only where enabled                                          | WebKitGTK has no WebGPU: native ORT or WASM                                                       |
| Model files   | downloaded from our origin on first use, size shown, cached (`gladoffice-stt`) | default model in the app; bigger ones on use (owner decision)                                     |
| Mobile app    | base only, transcribe files; no live dictation in batch 1                      | —                                                                                                 |

Everything works on the web; desktop is only faster and offers bigger models (TODO 1425).

## 6. Agent, CLI and MCP (parity)

- **Core op** `transcribe(source, { language?, model?, task?: 'transcribe'|'translate',
words?: boolean, vad?: boolean }) → Transcript` in `@gladoffice/stt`, wrapped in
  agent-core as an op available to the in-app agent.
- **Video**: op `transcribeCaptions({ source: 'all'|'voice'|clipId, language?, replace? })`
  that runs `transcribe` then `setCaptions` (one undo step). `design read` already shows cues.
- **Audio**: op `transcribe` on the open audio document; result attached as the document's
  transcript (if the Audio model gets a transcript field: `.gladaudio`? decide in spec;
  Formats final before Alpha means compatible additions only).
- **CLI**: `gladoffice transcribe <media> [--lang auto|zh|en…] [--model base|small|turbo]
[--format srt|vtt|ass|txt|json] [--words] [--translate] [-o out]`; `design apply` with
  `transcribeCaptions` for video documents. Models in the CLI come from the same heavy-files
  folder or a `--models <dir>` path; the CLI never downloads from a third party.
- **MCP**: tool `transcribe` (same arguments; returns the JSON transcript or writes a file).
- The parity guard's allowlist does not grow.

## 7. Test plan (spec first, test first)

- **Spec**: new `docs/spec/stt.md` (decisions, package, models, UI, ops, acceptance names),
  edits to video.md 10, audio.md, the subtitle editor spec, docs dictation, ai.md (agent op),
  conversions.md (CLI). `/licenses`, `NOTICE`, `ASSET-MODIFICATIONS.md` for model files.
- **PoC first** (`../tmp/stt-poc/`, about one agent-day): export/verify ONNX for base,
  small, turbo; measure on the reference machine (20 threads, RTX 3050 Ti, Linux) at load
  below 15, three runs each, median and spread, as native-compute.md requires:
  real-time factor on WASM (Node and Chromium), WebGPU (Chromium), native CPU, CUDA; first-
  load time; peak memory; download size. Inputs: 1 min English, 1 min Mandarin, 1 min mixed
  zh/en, 10 min talk with music. Same table for Moonshine streaming tiny (en, zh) for the
  dictation decision.
- **Accuracy golden set** (`fixtures-local`, CC0/own recordings, plus synthetic speech from
  our own Kokoro TTS with known text and word times): WER (en) / CER (zh) per model within a
  stated bound; word-time error median < 120 ms against the TTS word times.
- **Unit** (Vitest, Node, no browser): mel against reference values (Python export at dev
  time only, like the TTS golden tests); tokenizer round trips; decoder on a tiny fixture
  with a stub session; DTW alignment; VAD segmentation; `toCues` line splitting (Latin and
  CJK, max length, no overlap, ≥200 ms); zh script conversion; SRT/VTT/ASS output through
  the shared subtitle module.
- **E2E** (Chromium first, `--workers=1`, port 4174): Video "Transcribe speech" on a short
  fixture with the base model served locally → cues appear, undo removes them; download
  dialog shows size and Cancel works offline; Audio transcript click-to-seek; Docs dictation
  with a fake microphone (`--use-file-for-fake-audio-capture`) inserts text; no request
  leaves the origin (network assertion, as the existing third-party guard does).
- **CLI/MCP**: `transcribe` on the fixture writes SRT matching a golden file; MCP schema
  test; parity guard.
- **Desktop**: `native_onnx_run` path vs WASM path give identical text on the fixture
  (tolerance: same tokens greedy); fallback test with `gladoffice.native.off`.

## 8. Risks

- **CLI audio decoding**: the CLI has no `decodeAudioData`. WAV/FLAC are readable with
  audio-core; MP3/MP4/AAC in Node need a decoder (no ffmpeg, no GPL). Option: accept WAV,
  FLAC, Ogg/Opus only in batch 1 and document it, or reuse whatever the Video export uses.
- **Whisper hallucinations** on silence and music: VAD gating, no-speech threshold,
  compression-ratio check, drop repeated segments.
- **WASM speed**: base on WASM threads should be usable for files; small on WASM is likely
  too slow for long videos; the dialog estimates time from the measured RTF and the length.
- **Decoder IPC cost** on desktop (many tiny runs): measure; one native command if needed.
- **Memory**: turbo fp16 needs ~2 GB VRAM/RAM; the 3050 Ti has 4 GB; keep one STT session
  set open at a time and release on idle.
- **Bundle budgets**: all of `stt`, `stt-ui` and models load on use (`onUseAfterOpen`);
  nothing touches first-open budgets.

## 9. Owner decisions needed

1. **Go with Whisper** (Apache-2.0 code and weights) as the one engine, Silero VAD (Apache-2.0) beside it.
2. **Training-data note**: accept Whisper's undisclosed web training data, stated on
   `/licenses` and in `NOTICE` (as for Places2 and LongMaoData).
3. **Default web model**: base (~80 MB, recommended) or tiny (~40 MB, faster, clearly worse
   in Chinese) or small (~250 MB).
4. **Desktop models**: bundle base/small in the app and download turbo from our domain on
   first use? This is a first native download; native-compute.md says native code "never
   downloads anything", so either amend it (our own domain only) or bundle turbo (~0.8 GB).
5. **CUDA build** (+280 MB, already an open question in native-compute.md) matters more
   here: turbo on CUDA is the main desktop win.
6. **Is on-device transcription an "AI control"** hidden until a provider is configured? The
   plan says no (no request, no provider), like TTS and Remove Background.
7. **Dictation** in the first Beta batch or the second; Moonshine streaming as its engine if
   the PoC shows Whisper's latency is too slow.
8. **Diarization**: worth a licence check and ~2 agent-days, or not in Beta.
9. **Chinese script**: output follows the UI language (zh-CN simplified, zh-TW traditional)
   by default, with a choice in the dialog; ship an OpenCC-derived t2s table (Apache-2.0).
10. **SenseVoice / Paraformer**: confirm they stay out (FunASR model licence), and that
    Qwen3-ASR (Apache-2.0) is evaluated for the desktop Chinese tier only after batch 1.
11. TODO 1148 (side-car subtitle naming) is independent; it can ride with batch 1 when the
    owner says start.

## 10. Sources

- Whisper: https://github.com/openai/whisper (MIT, code and weights), model cards
  https://huggingface.co/openai/whisper-large-v3-turbo
- ONNX exports: https://huggingface.co/onnx-community/whisper-large-v3-turbo ,
  https://huggingface.co/onnx-community/whisper-large-v3-turbo_timestamped
- transformers.js word timestamps / WebGPU issues: https://github.com/huggingface/transformers.js/issues/1358 ,
  https://github.com/huggingface/transformers.js/issues/1590
- whisper.cpp: https://github.com/ggml-org/whisper.cpp (MIT; WASM bench https://whisper.ggerganov.com/bench)
- distil-whisper: https://github.com/huggingface/distil-whisper (MIT, English)
- Moonshine: https://github.com/moonshine-ai/moonshine and its LICENSE (MIT except listed
  legacy non-streaming non-English models), models
  https://moonshine-voice.readthedocs.io/en/latest/models/available-models/ ,
  papers https://arxiv.org/abs/2509.02523 , https://arxiv.org/abs/2602.12241
- Parakeet TDT 0.6B v3: https://huggingface.co/nvidia/parakeet-tdt-0.6b-v3 (CC-BY-4.0, 25 European languages)
- SenseVoice: https://huggingface.co/FunAudioLLM/SenseVoiceSmall ; FunASR model licence
  https://github.com/modelscope/FunASR/blob/main/MODEL_LICENSE
- Qwen3-ASR: https://huggingface.co/Qwen/Qwen3-ASR-0.6B (Apache-2.0), https://github.com/QwenLM/Qwen3-ASR ,
  report https://arxiv.org/abs/2601.21337
- Voxtral: https://mistral.ai/news/voxtral-transcribe-2
- Silero VAD: https://github.com/snakers4/silero-vad (MIT)
- Diarization: sherpa-onnx https://github.com/k2-fsa/sherpa-onnx (Apache-2.0), models
  https://csukuangfj.github.io/sherpa/onnx/speaker-diarization/models.html ,
  pyannote segmentation-3.0 https://huggingface.co/pyannote/segmentation-3.0 (MIT, gated)
- Not re-verified today (from model cards known before; check in the PoC): Canary licences,
  Vosk per-model licences, 3D-Speaker embedding licence, Whisper int8 file sizes.
