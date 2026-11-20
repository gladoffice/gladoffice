<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/ocr

Text recognition shared by the PDF editor's OCR and the image editor's Recognise text:
tesseract.js (one SIMD LSTM core), a PNG in, word boxes out, and the reading of the best
orientation. Everything loads on first use; this package changes no document.

## Public API

- `.`: `createOcrWorker(langs, assets, onProgress?)`, `recognizeImage(worker, png)` (words
  with their box, confidence, block and line), `wordsOf(data)`,
  `recognizeBestOrientation(worker, render, detect?, beforePass?)` (reads as it stands, then
  the other three quarter turns when that reads poorly), `passScore`, and the types
  `OcrWord`, `OcrAssets`, `OcrProgress`, `OcrRotation`, `OcrRaster`, `OcrPass`, `OcrWorker`.
- `./browser-assets`: `browserOcrAssets()`, the worker, core and `pdf/tessdata/<hash>/`
  URLs on the page's own origin (the folder is built by `apps/pdf/vite.gladoffice.ts`).

The language codes, their names and the remembered OCR language are in
`@gladoffice/i18n/ocr-languages`.

## Test

- `bun run --filter @gladoffice/ocr test` and `bun run --filter @gladoffice/ocr typecheck`
  (stubs only; the real recognition is tested by `apps/pdf/tests/engine/ocr.test.ts`).

## Rules

- No third-party requests: every file comes from our own origin.
- Import it lazily (`import('@gladoffice/ocr')`): tesseract.js is not in any first open.

Spec: [docs/spec/editors/pdf.md](../../docs/spec/editors/pdf.md) (OCR),
[docs/spec/image-editor.md](../../docs/spec/image-editor.md) (Recognise text),
[docs/spec/architecture.md](../../docs/spec/architecture.md) (Heavy files on use).
