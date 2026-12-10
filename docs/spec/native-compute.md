<!-- SPDX-License-Identifier: Apache-2.0 -->

# Native compute in the desktop app

## Multi-core OCR

OCR of a scanned PDF recognises its pages in parallel, in the browser and in the desktop app
alike (owner, 2026-12-05, TODO.md Beta "Multi-core research", pulled forward 2026-12-10). It
needs no native code: tesseract.js already runs each recogniser in its own Web Worker (a
`worker_threads` thread in Node), so several workers read several pages at once. The image
editor's Recognize text reads one picture with its own worker and is not part of this.

- **The pool** (`OcrPool` in `@gladoffice/ocr`, `packages/ocr/src/pool.ts`): the Tesseract workers of one language
  set. A run hands out its pages to at most `ocrPoolSize(pages)` workers, each taking the
  next page when it finishes one; workers are started only as a run needs them, so a
  single-page run starts one. The others start once the first has loaded its language data,
  so a first use downloads it once (then it is in the browser's cache), not once per worker. The PDF editor keeps the pool between runs, as it kept its one
  worker (editors/pdf.md, OCR: 2 minutes idle, dropped after a failed or cancelled run and
  when another language set is used).
- **How many workers:** min(pages, cores − 1, 4, memory budget). Cores are
  `navigator.hardwareConcurrency` (Node: `os.availableParallelism()`); the memory budget is
  a quarter of `navigator.deviceMemory` (Node: total memory; 4 GB when the browser does not
  say, as Firefox and Safari do not) divided by `OCR_WORKER_MB`, the measured size of one
  worker reading a 300 dpi A4 page. Four is the cap because the pages are drawn by one
  PDFium worker and the gain flattens above it (measurements below).
- **Order:** pages are read in any order but delivered in page order: page k's text layer is
  added only after the pages before it. The progress keeps its meaning: `done` counts pages
  whose text layer is added, `page` is the page a status line comes from.
- **A failing page:** a page whose recognition or drawing throws is left without text, its
  worker is ended and replaced for the next page, and the run goes on; the run's result
  counts it in `pagesFailed`. When no page was read, the run throws the first page's error.
  A worker that cannot start (language data missing) fails the whole run.
- **Cancel:** the run's `beforePage` throwing (the AI run's stop, a document that changed)
  or its `AbortSignal` (the busy overlay's Cancel) ends every worker of the pool at once,
  mid-page, and the run rejects at once; tesseract.js has no other way to stop a page.

Acceptance: `the pool delivers results in page order whatever order the pages finish`,
`the pool uses at most its size and one worker for one page`, `the other workers start once
the first one is ready`, `a failing page is reported
and the others are kept`, `cancelling the pool ends every worker and rejects at once`,
`the pool size follows cores, memory and the cap` (`packages/ocr/tests/pool.test.ts`);
`OCR recognises pages on several workers and adds the text in page order`, `OCR keeps the
other pages when one page fails`, `cancelling OCR ends every worker`
(`apps/pdf/tests/engine/ocr-warm.test.ts`).
