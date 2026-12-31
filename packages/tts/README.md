<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/tts

Offline text to speech for Chinese and English: Kokoro v1.1-zh (q4) in onnxruntime-web (in a
Worker in the browser, its WebAssembly build in Node), our own G2P (`src/g2p/zh/`,
`src/g2p/en/`), the tokenizer, sentence chunking, streaming synthesis with Cancel and word
times. Streamed chunks use the loudness of their sound. The joined line is normalised to
−16 LUFS with the mono line on both mix channels (about −19 LUFS on one), with a −1 dBTP ceiling. No UI.

## Public API (docs/spec/tts.md, 11)

- `.`: the types (`src/api.ts`), `VOICES`, `phonemize`, `tokenize`, `chunkWords`,
  `wordTimes`, `synthesize` on any `SpeechModel`, and `collect` for a plain join of streamed chunks.
- `./client`: `speech: SpeechEngine` in the browser (one Worker, files from `tts/<hash>/` and
  `ort/<hash>/`, loaded on first use).
- `./node`: `nodeSpeech(dir?)` returns a `SpeechEngine` with one model session. The sources
  default to `files/` beside `src/`. A bundle passes its speech folder. Both engines return
  the normalised line and its WAV from `speakAll`.

## Layout

- `src/g2p/`: text to Kokoro phonemes; `src/g2p/load.ts` binds both G2Ps to their data.
- `src/tokenize.ts`, `src/chunk.ts`, `src/timing.ts`, `src/synth.ts`, `src/model.ts`
  (the ONNX graph's names), `src/engine.ts` (a request on an opened model).
- `src/robot/`: the robot voice, made by code alone, with its own small Chinese data
  (`data/`, from `tools/tts/robot/build.mjs`) and the robot singer's English words
  (`@gladoffice/music-core/lexicon-en`); it needs nothing of `files/`.
- `src/worker.ts`, `src/protocol.ts`, `src/client.ts`: the browser's worker.
- `files/` (git-ignored, pack group `tts`): `model.onnx` (the chosen variant),
  `voices/<id>.bin`, `zh/` (`tools/tts/zh/build.mjs`), `en/` (`tools/tts/en/build.mjs`) and
  their licences.

## Test

- `bun run --filter @gladoffice/tts test` and `bun run --filter @gladoffice/tts typecheck`.
  `tests/model.test.ts` runs the real model when `files/` has it, and is skipped otherwise.

## Rules

- No GPL code or data in the package: misaki and espeak-ng only generate golden test
  expectations at development time (`tools/tts/`).
- The model, voices and data are never bundled or precached; they load on first use.
- No browser global outside `src/worker.ts` and `src/client.ts`.

Spec: [docs/spec/tts.md](../../docs/spec/tts.md).
