<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/tts

Offline text to speech for Chinese and English: Kokoro v1.1-zh in onnxruntime (onnxruntime-web
in a Worker, onnxruntime-node in the CLI), our own G2P (`src/g2p/zh/`, `src/g2p/en/`), the
tokenizer, sentence chunking, streaming synthesis with Cancel and word times. No UI.

## Layout

- `src/g2p/zh/`, `src/g2p/en/`: text to Kokoro phonemes. `src/g2p/index.ts`: language runs.
- `files/` (git-ignored, pack group `tts`): the model, the voices and the G2P data.

## Test

- `bun run --filter @gladoffice/tts test` and `bun run --filter @gladoffice/tts typecheck`

## Rules

- No GPL code or data in the package: misaki and espeak-ng only generate golden test
  expectations at development time (`tools/tts/`).
- The model, voices and data are never bundled or precached; they load on first use.

Spec: [docs/spec/tts.md](../../docs/spec/tts.md).
