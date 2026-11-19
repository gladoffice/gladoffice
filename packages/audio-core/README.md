<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/audio-core

The audio editor's engine, DOM-free and tested without a browser: the audio document
(`AudioDoc`: tracks, clips, undoable edits), effects on `Float32Array` channels, the mix,
WAV reading and writing, peaks for the waveform, resampling, the header sniffer, FLAC, and
the operation catalogue shared by the editor's agent and the CLI/MCP tools. The editor UI
is `apps/audio`; decoding compressed formats is the browser's job there.

## Public API

- `.`: `AudioDoc`, `renderClips`, the effects, `mix`, `peaks`, `resample`, `readWav`,
  `writeWav`, `isWav`, `sniffCodec` and the other sniffers.
- `./ops`: `AUDIO_OP_NAMES`, `audioOpCatalogBody`, `parseAudioOp`, `applyAudioOps`, `applyAudioOpsSync`.
- `./inspect`: `describeAudio` (for `audio_read`) and `checkAudio` (for `audio_check`).
- `./flac`, `./flac-decode`: the FLAC encoder, and a minimal decoder for the CLI and tests.
- `./noise` (noise reduction), `./stretch` (tempo and pitch): loaded on use.
- `./fft`: an in-place radix-2 complex FFT (also used by `tools/av-sync.mjs`).
- `./encoders/*`: browser encoders (MP3 via WebAssembly, Opus, the Ogg muxer) and `./encoders/encode`: `encodeAudio` (WAV, FLAC, MP3: the one encode path of the Audio and Music editors and the CLI) and `stereo()`.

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
- The MP3 and FLAC encoders, muxers, noise reduction and stretch stay out of the editor's first open.

Spec: [docs/spec/audio.md](../../docs/spec/audio.md) (Packages, Formats, AI, Budgets).
