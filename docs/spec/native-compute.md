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
  so a first use downloads it once (then it is in the browser's cache), not once per worker.
  The PDF editor keeps one warm worker between runs, as before (editors/pdf.md, OCR: 2
  minutes idle, dropped after a failed or cancelled run and when another language set is
  used): when a run ends well the pool ends all its workers but the first at once, so four
  workers' 660 MB do not wait idle; the next run starts only the workers it lacks.
- **Drawing ahead:** a page is drawn (rendered and encoded as PNG) before a worker is free
  to read it: when a worker takes page i, page i + size is asked for, so the one drawing
  thread works while the workers read, and at most `size` drawn pages (about 1 MB of PNG
  each) wait. Only the upright drawing is made ahead; the turned ones that orientation
  detection needs are drawn when asked.
- **How many workers:** min(pages, cores − 1, 4, memory budget). Cores are
  `navigator.hardwareConcurrency` (Node has it too); the memory budget is a quarter of
  `navigator.deviceMemory` divided by one worker's measured size for the run's largest page
  drawing (`ocrWorkerMb`: 44 MB plus 14 MB per megapixel, so about 166 MB for A4 at 300 dpi
  and 492 MB at the 32-megapixel drawing cap). Where the browser does not give
  `deviceMemory` (Firefox, Safari, iOS; Node) at most 2 workers run: nothing says more
  would fit, and mobile Safari closes a tab near 1 GB. Four is the cap: one thread draws every page (about
  0.8 s each), which keeps up with four workers (about 1.1 s per page between them) but not
  with many more, and four workers already hold about 660 MB while reading (measurements
  below). A second PDFium worker for drawing is not used: it would cost a second copy of
  the open document for a gain that drawing ahead already takes.
- **Order:** pages are read in any order but delivered in page order: page k's text layer is
  added only after the pages before it. The progress keeps its meaning: `done` counts pages
  whose text layer is added, `page` is the page a status line comes from.
- **A failing page:** a page whose recognition or drawing throws is left without text, its
  worker is ended and replaced for the next page, and the run goes on; the run's result
  counts it in `pagesFailed`. When no page was read, the run throws the first page's error.
  A page that could not be drawn fails alone and keeps its worker. A worker whose thread
  dies (a Web Worker's `error`, a Node thread's `error` or `exit`) fails the page it was
  reading, since tesseract.js never settles that job, and the run goes on with a fresh
  worker; a kept worker that died while idle is replaced before the next run uses it.
  A worker that cannot start (language data missing) fails the whole run. Workers are made
  with an `errorHandler`, because tesseract.js otherwise rethrows a failed job inside its
  worker's message handler: in the Office conversion's worker that uncaught error ended the
  whole conversion. The OCR dialog's closing message names the unread pages
  (`dialogs.ocr.unread`); the AI op's reply does too.
- **Progress while starting:** a worker loading its language data reports it as the page it
  is about to read, so a first use in a large language shows the download.
- **Cancel:** the run's `beforePage` throwing (the AI run's stop, a document that changed)
  or its `AbortSignal` (the busy overlay's Cancel) ends every worker of the pool at once,
  mid-page, and the run rejects at once; tesseract.js has no other way to stop a page. No
  page is drawn ahead after it (the drawings already sent to the PDFium worker, at most one
  per worker, still finish), and a page whose text was being added when it came is left
  alone. The Office conversion's progress counts pages done, so it only moves forward.

Measured 2026-12-10 on this machine (20 cores, Node 24, `ocrPages` as the Office conversion
calls it: pages drawn at 300 dpi on the calling thread, recognised in `worker_threads`), a
12-page French report from the Word corpus turned into a scan (each page rasterised at
200 dpi), `fra`, orientation detection off, niced through the shared heavy-job lanes while
other agents kept the load at 20 to 60, so wall times are noisy and CPU time is the steady
figure. Script: `../tmp/native-mc-ocr/zz-ocr-bench.test.ts`.

| Workers | Wall, 3 runs (load)                    | CPU time           | Words |
| ------- | -------------------------------------- | ------------------ | ----- |
| 1       | 101.1 s (22), 98.9 s (52), 71.1 s (30) | 73.7, 60.3, 61.7 s | 3,757 |
| 4       | 53.1 s (44), 22.2 s (38), 19.7 s (31)  | 74.3, 60.2, 57.3 s | 3,757 |

The same CPU time and the same words: the pool adds no work and changes no result; at
similar load four workers finish 3.6× sooner (71.1 → 19.7 s). Recognition alone (8 reads of
one page, one worker against four): 46.7 → 19.9 s and 65.6 → 17.3 s at load 50 to 74, CPU
35 to 38 s either way. One page costs about 0.5 s to draw and 0.3 s to encode as PNG, both
on the single drawing thread, against about 4.5 s of recognition. Memory: one worker holds
44 MB after loading `fra` and about 160 MB after reading a 300 dpi page (WebAssembly memory
does not shrink), four about 660 MB; hence `ocrWorkerMb` (44 MB plus 14 MB per megapixel of the
page's 8.4-megapixel drawing), and the idle pool keeps only one.

Drawing ahead, four workers, the run before it (each worker drew its next page only after
reading the last) against drawing ahead, interleaved, same setup:

| Four workers  | Wall, 3 runs (load)                   | CPU time           |
| ------------- | ------------------------------------- | ------------------ |
| without       | 19.4 s (33), 20.7 s (26), 47.5 s (23) | 57.3, 59.7, 73.4 s |
| drawing ahead | 18.2 s (30), 17.6 s (24), 27.8 s (39) | 58.8, 52.0, 70.9 s |

6 to 15 % sooner in the quieter runs, against a floor of CPU time ÷ 4 = 13 to 15 s; the rest
is the first page's drawing and the last pages' tail, which a second drawing worker would
not remove. Left: the same in headless Chromium on a built preview (the PDFium worker draws
there), on a quiet machine.

Acceptance: `the pool delivers results in page order whatever order the pages finish`,
`the pool uses at most its size and one worker for one page`, `the other workers start once
the first one is ready`, `after a run the pool keeps one warm worker and ends the others`, `a failing page is reported
and the others are kept`, `cancelling the pool ends every worker and rejects at once`,
`the pool size follows cores, memory, page size and the cap`, `a starting worker reports its
language download`, `a page error that is not the worker’s keeps the worker`, `a worker that
dies fails its page, and the run goes on with a fresh worker`
(`packages/ocr/tests/pool.test.ts`), `a failed recognition never throws outside its own
promise`, `a worker that dies says so, in Node and in a browser`
(`packages/ocr/tests/worker-options.test.ts`);
`OCR recognises pages on several workers and adds the text in page order`, `OCR keeps the
other pages when one page fails`, `cancelling OCR ends every worker`, `OCR draws the next
pages while the workers read, at most one per worker waiting`, `OCR without a memory figure
reads on two workers and draws nothing after Cancel` (`apps/pdf/tests/engine/ocr-warm.test.ts`);
`the OCR dialog names the pages that could not be read` (`apps/pdf/tests/app/pdf-agent-ocr.test.ts`).
