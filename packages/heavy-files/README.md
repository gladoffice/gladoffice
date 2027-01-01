<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/heavy-files

Heavy files on use (docs/spec/architecture.md, Heavy files on use): the build copies a set of
files into a folder named by their content (`<path>/<hash>/`), in pieces of at most 20 MiB and
gzipped when the host would not compress them, with a `files.json` list; a worker downloads
them with progress and Cancel. Also the one onnxruntime-web runtime (`ort/<hash>/`) shared by
Remove Background (`@gladoffice/cutout`), speech (`@gladoffice/tts`) and speech to text
(`@gladoffice/stt`).

## Public API

- `.` (worker and Node): `LIST_FILE`, `pieceUrls`, `download`, `readList`, `loadFile`
  (joins pieces, decompresses `.gz`), `downloadBytes`, `gunzip`, `forgetStored`.
- `./ort` (worker): `RUNTIMES`, `hasGpu`, `hasNative`, `nativeFirst`, `withBackend` (the
  desktop app's native ONNX Runtime first, then WebGPU, WebAssembly when they fail),
  `readOrt`, `runtimeBytes`, `openOrt` (`native` answers the onnxruntime-web subset the models
  use, `src/native-onnx.ts`; docs/spec/native-compute.md, ONNX Runtime, The page's side).
- `./native-page` (page): `serveNativeOnnx(worker)`, one call after starting a model worker:
  hands it a port to the app's `native_onnx_*` commands, or tells it there is none.
- `./in-app` (page): `filesInApp()`, true in the desktop and mobile apps, which carry the heavy
  files, so no dialog announces a first-use download or shows download progress there
  (docs/spec/desktop.md, Web-only features).
- `files.ts` (not an export; the web build's config imports it by path): `heavyFolder`,
  `ortFolder`, `heavyDevFiles` (the dev server's plugin).

## Test

- `bun run --filter @gladoffice/heavy-files test` and `bun run --filter @gladoffice/heavy-files typecheck`

## Rules

- Nothing here is precached or bundled into a first open; the service worker keeps each
  folder in its own cache (`gladoffice-cutout`, `gladoffice-ort`, `gladoffice-tts`). Models
  downloaded on their own (speech to text, Smart Denoise, Colorize) are in `gladoffice-models`
  (`MODELS_CACHE`).
