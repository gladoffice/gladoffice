<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/translate

Translation on the device: the Bergamot engine (WebAssembly) with Mozilla's models, in a Worker in
the browser and directly in Node. It takes the AI provider's place as a `Translator` of
`@gladoffice/i18n/translate-texts`. No UI. Spec:
[docs/spec/translate-offline.md](../../docs/spec/translate-offline.md).

## Public API

- `.`: `deviceTranslator(device, from, onDownload?)` (the `Translator`), `routeOf(from, to)`
  (the models a pair takes, or null), `detectLanguage(text)`, the types.
- `./client`: `offlineTranslator` in the browser (one Worker, models from `models/<sha>/`) and
  `offlineModels()`, the models this build has.
- `./node`: `nodeTranslator(dir)`, reading the pack's folder.

## Layout

- `src/device.ts`: the `Translator`; `src/marks.ts` (formats as HTML tags, which the engine
  carries), `src/anchors.ts` (formats in Chinese, Japanese and Thai), `src/detect.ts`,
  `src/tokens.ts` (addresses, fields and codes, which must come back unchanged).
- `src/engine.ts`, `src/sentences.ts`: the engine on opened models; `src/vendor/bergamot/`:
  Firefox's script for it (MPL-2.0; its README says from where).
- `src/protocol.ts`, `src/worker.ts`, `src/client.ts`: the browser's worker.
- `files/` (git-ignored, pack group `translate`): `engine.wasm.gz` and a folder for each pair.
  `tools/translate/pin.mjs` writes the pins of Mozilla's newest files (`models.json`);
  `node tools/translate/fetch.mjs packages/translate/files` downloads and checks them.

## Test

- `bun run --filter @gladoffice/translate test` and `… typecheck`. `tests/engine.test.ts` runs
  the real models when `files/` or `GLADOFFICE_TRANSLATE_DIR` holds them, else it is skipped.

## Rules

- The models are never bundled or precached; they load on first use, from our own origin.
- No browser global outside `src/worker.ts` and `src/client.ts`.
