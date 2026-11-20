<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/heavy-files

Heavy files on use (docs/spec/architecture.md, Heavy files on use): the build copies a set of
files into a folder named by their content (`<path>/<hash>/`), in pieces of at most 20 MiB and
gzipped when the host would not compress them, with a `files.json` list; a worker downloads
them with progress and Cancel. Also the one onnxruntime-web runtime (`ort/<hash>/`) shared by
Remove Background (`@gladoffice/cutout`) and speech (`@gladoffice/tts`).

## Public API

- `.` (worker and Node): `LIST_FILE`, `pieceUrls`, `download`, `readList`, `loadFile`
  (joins pieces, decompresses `.gz`), `downloadBytes`, `gunzip`, `forgetStored`.
- `./ort` (worker): `RUNTIMES`, `hasGpu`, `withBackend` (WebGPU first, WebAssembly when it fails), `readOrt`, `runtimeBytes`, `openOrt`.
- `./in-app` (page): `filesInApp()`, true in the desktop and mobile apps, which carry the heavy
  files, so no dialog announces a first-use download or shows download progress there
  (docs/spec/desktop.md, Web-only features).
- `files.ts` (not an export; the web build's config imports it by path): `heavyFolder`,
  `ortFolder`, `heavyDevFiles` (the dev server's plugin).

## Test

- `bun run --filter @gladoffice/heavy-files test` and `bun run --filter @gladoffice/heavy-files typecheck`

## Rules

- Nothing here is precached or bundled into a first open; the service worker keeps each
  folder in its own cache (`gladoffice-cutout`, `gladoffice-ort`, `gladoffice-tts`).
