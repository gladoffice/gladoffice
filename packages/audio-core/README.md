<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/audio-core

The audio editor's engine, DOM-free and tested without a browser: the audio document
(`AudioDoc`: tracks, clips, undoable edits), effects on `Float32Array` channels, the mix,
WAV reading and writing, peaks for the waveform, resampling, the header sniffer, FLAC, and
the operation catalogue shared by the editor's agent and the CLI/MCP tools. The editor UI
is `apps/audio`; decoding compressed formats is the browser's job there.

## Public API

The entries that matter; `package.json` lists them all.

- `.`: `AudioDoc`, `renderClips`, the effects, `mix`, `peaks`, `resample`, `readWav`,
  `writeWav`, `isWav`, `sniffCodec` and the other sniffers.
- `./ops`: `AUDIO_OP_NAMES`, `audioOpCatalogBody`, `parseAudioOp`, `applyAudioOps`, `applyAudioOpsSync`.
- `./score-source`: a `.gladmusic` as a clip's sound (docs/spec/audio.md, Score tracks), with
  `./score-bytes` (is it a score or a `.gladsound`) and `./recorded` (does a track play as recorded).
- `./score-sound`: `scoreMeter` and `measureScore`, the sound of a rendered score in figures
  (for `music_check`).
- `./inspect`: `describeAudio` (for `audio_read`) and `checkAudio` (for `audio_check`).
- `./flac`, `./flac-decode`: the FLAC encoder, and a minimal decoder for the CLI and tests.
- `./hum-audio`: a hummed take for `transcribeAudio` as mono samples, WAV and FLAC only
  (`readHumAudio`, `isLosslessAudio`, `MAX_HUM_BYTES`), shared by the CLI and the Music
  editor's AI panel (docs/spec/music/hum.md).
- `./gladsound` (a `.gladsound` as a clip's sound), `./curve-op` (volume and pan curves), `./project`
  (`.gladaudio`): loaded on use.
- `./noise` (noise reduction), `./stretch` (tempo and pitch): loaded on use.
- `./fft`: an in-place radix-2 complex FFT (also used by `tools/av-sync.mjs`).
- `src/ops-effects.ts`: the catalogue's Beta effects (schemas and notes), each loading its
  module on first use: `src/dynamics.ts` (compressor, limiter), `src/space.ts` (reverb, echo),
  `src/filters.ts` (high-pass, low-pass, de-click), `src/channels.ts` (mono, swap,
  balance, speed, volume envelope).
- `./wav-labels` (labels as WAV cue points), `./chapters` (labels as the chapters of an MP3, FLAC
  or Ogg), `./text-tags` (the other text tags of a sound file, as a project keeps them), `./label-parts` (one part of the mix per range
  label): the labels' files (`src/ops-labels.ts` holds their ops).
- `./encoders/*`: browser encoders (MP3 via WebAssembly, Opus, the Ogg muxer) and `./encoders/encode`: `encodeAudio` (WAV, FLAC, MP3 and M4A by the bundled AAC encoder: the one encode path of the Audio and Music editors and the CLI) and `stereo()`. `./encoders/m4a`: `encodeM4aPcm` (a whole sound by the bundled AAC encoder) and `muxAac`, over `./encoders/mp4-mux` (our M4A writer, also the Audio editor's).
- `./encoders/aac-choice` (imports nothing): `AAC_BITRATE` (192 kbit/s, every AAC the app
  writes), `nativeAac` (the browser's encoder at a rate, channel count and bitrate) and
  `aacWritable(native, load)`, which imports the fallback only where the browser refuses and
  answers no when it cannot load.
- `./encoders/aac-fallback`: `registerAacFallback({ bitrate })` registers the bundled AAC-LC
  encoder with Mediabunny for the configurations the browser's `AudioEncoder` refuses at
  that bitrate (resolves whether AAC can be written), `aacFallbackRuns`; on a page it
  encodes in its own Worker (`aac-worker.ts`). `./encoders/fdk-aac`: the encoder itself (`createAacStream`,
  `encodeAacPcm` for a whole sound, `aacModule`), docs/spec/video.md 4 › The bundled AAC
  encoder.

## Layout

- `src/`: one module per subject (`model.ts`, `effects.ts`, `mix.ts`, `wav.ts`, `ops.ts`, …).
- `src/encoders/`: browser-only code, checked by its own `tsconfig.encoders.json`.
- `tests/`: unit tests per module.

## Test

- `bun run --filter @gladoffice/audio-core test` and `bun run --filter @gladoffice/audio-core typecheck` (core and encoders)

E2E through the editor: `e2e/web/audio.spec.ts`, `e2e/web/audio-long-actions.spec.ts`.

## Rules

- No DOM outside `src/encoders/`.
- `src/encoders/rusty_mp3.wasm` is built, not hand-edited: `tools/mp3-wasm/` (see `ASSET-MODIFICATIONS.md`).
- `src/encoders/fdk_aac.wasm` is built, not hand-edited: `tools/aac-wasm/` (Fraunhofer FDK
  AAC licence; NOTICE.md offers its source).
- The MP3, AAC and FLAC encoders, muxers, noise reduction and stretch stay out of the editor's first open.

Spec: [docs/spec/audio.md](../../docs/spec/audio.md) (Packages, Formats, AI, Budgets).
