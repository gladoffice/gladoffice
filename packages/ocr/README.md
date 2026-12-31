<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/ocr

Text recognition shared by the PDF editor's OCR, the image editor's Recognize text (in the
app and the CLI) and the AI attachments:
tesseract.js (one SIMD LSTM core), a PNG in, word boxes out, and the reading of the best
orientation. Everything loads on first use; this package changes no document.

## Public API

- `.`: `createOcrWorker(langs, assets, onProgress?)`, `recognizeImage(worker, png)` (words
  with their box, confidence, block and line), `wordsOf(data)`,
  `recognizeBestOrientation(worker, render, detect?, beforePass?)` (reads as it stands, then
  the other three quarter turns when that reads poorly), `passScore`, and the types
  `OcrWord`, `OcrAssets`, `OcrProgress`, `OcrRotation`, `OcrRaster`, `OcrPass`, `OcrWorker`;
  the multi-core pool `OcrPool` (`run` reads items on several workers and delivers them in
  order; Cancel and a failing item as in the spec) and `ocrPoolSize(pages)`.
- `./browser-assets`: `browserOcrAssets()`, the worker, core and `pdf/tessdata/<hash>/`
  URLs on the page's own origin (the folder is built by `apps/pdf/vite.gladoffice.ts`).

The language codes, their names and the remembered OCR language are in
`@gladoffice/i18n/ocr-languages`.

## Test

- `bun run --filter @gladoffice/ocr test` and `bun run --filter @gladoffice/ocr typecheck`
  (stubs only; the real recognition is tested by `apps/pdf/tests/engine/ocr.test.ts`).

In the desktop app `createOcrWorker` reads with PP-OCRv6 medium once its models are downloaded
(`src/large/`; `browserOcrAssets().large` opens it; `./large-models` says which languages it reads,
`./large-port` hands it to a worker). Else it answers a worker on the app's own Tesseract when its
caps list every language (`src/native.ts`), with the same `recognize` and `terminate`; a page
that fails there is read by tesseract.js ([native-compute.md](../../docs/spec/native-compute.md), OCR).

## Rules

- No third-party requests: every file comes from our own origin. Outside Node,
  `createOcrWorker` starts tesseract.js only when `workerPath`, `corePath` and `langPath` are
  all given and resolve to the page's own origin and scheme (a missing one would come from
  jsdelivr; another host, `data:` and `blob:` are refused), and passes it the absolute URLs it
  checked (`tests/worker-options.test.ts`).
- Import it lazily (`import('@gladoffice/ocr')`): tesseract.js is not in any first open.

Spec: [docs/spec/editors/pdf.md](../../docs/spec/editors/pdf.md) (OCR),
[docs/spec/native-compute.md](../../docs/spec/native-compute.md) (Multi-core OCR, OCR with the
large model),
[docs/spec/image-editor.md](../../docs/spec/image-editor.md) (Recognize text),
[docs/spec/architecture.md](../../docs/spec/architecture.md) (Heavy files on use).
