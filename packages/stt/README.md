<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/stt

Speech to text on the device: OpenAI Whisper (base or small, int8) with Silero VAD in
onnxruntime-web (in a Worker in the browser, its WebAssembly build in Node). Our own log-mel,
tokenizer, greedy decoder with Whisper's timestamp rules, DTW word times, and caption cues
through `@gladoffice/subtitles-core`. No UI. Spec: [docs/spec/stt.md](../../docs/spec/stt.md).

## Public API

- `.`: the types (`src/api.ts`: `Transcript`, `Transcriber`, `STT_MODELS`), `toSpeechRate`
  (any channels and rate to 16 kHz mono), `transcriptCues`, `transcriptText`, `LANGUAGES`.
- `LARGE_MODEL` (`turbo`): the desktop app's larger model, through `@gladoffice/cutout/larger` and the
  app's own ONNX Runtime (spec, 11); `missing` everywhere else.
- `./client`: `transcriber: Transcriber` in the browser (one Worker, files from `stt/<hash>/`
  and `ort/<hash>/`, loaded on first use, kept in the cache `gladoffice-models`).
- `./language`: a language as a person or an op names it.
- `./node`: `nodeTranscriber(dir?)`, a `Transcriber` reading `files/` (or `dir`).

## Layout

- `src/mel.ts`, `src/tokenizer.ts`, `src/vad.ts`, `src/decode.ts`, `src/align.ts`,
  `src/zh-script.ts` (`data/zh-script.json`, made by `tools/stt/zh-script.mjs`),
  `src/transcribe.ts` (the pipeline on opened models), `src/model.ts` (the graphs' names),
  `src/opened.ts`, `src/cues.ts`; `src/native.ts` (the graphs in the desktop app's runtime,
  their caches kept there).
- `src/worker.ts`, `src/protocol.ts`, `src/client.ts`: the browser's worker.
- `files/` (git-ignored, pack group `stt`): `vocab.tiktoken`, `vad.onnx`, `base/` and
  `small/` (`encoder.onnx`, `decoder.onnx`, `config.json`), the licences. Made by
  `tools/stt/model/` (README there: provenance, commands, sizes, measurements).

## Test

- `bun run --filter @gladoffice/stt test` and `bun run --filter @gladoffice/stt typecheck`.
  `tests/model.test.ts` runs the real model on speech from `@gladoffice/tts` when both
  packages' `files/` hold their models, and is skipped otherwise. `tests/native.test.ts`
  compares the desktop runtime with WebAssembly when it is given the built addon
  (`GLADOFFICE_ADDON`), its libraries (`GLADOFFICE_NATIVE_RESOURCES`) and a 16 kHz mono WAV
  (`GLADOFFICE_STT_SPEECH`).

## Rules

- No third-party code beyond onnxruntime-web; OpenCC's data only as the generated table.
- The models are never bundled or precached; they load on first use, from our own origin.
- No browser global outside `src/worker.ts` and `src/client.ts` (and the standard
  `Blob`/`CompressionStream`/`Response`, which Node has too).
