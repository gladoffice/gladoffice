# Native compute

## Multi-core batch (owner, 2026-12-05; pulled forward 2026-12-10)

Batch operations process files in parallel where the work leaves the page's thread (a worker,
the browser's own image decoder and encoders); work that needs the page (a hidden editor's
DOM, the one PDFium instance on the page) stays one file at a time. This is the web build's
path, so the desktop app gets it too; no native code.

### The shared helper (`@gladoffice/platform/map-limited`)

- `mapLimited(items, limit, run, signal?)`: each item's result in the items' order, with at
  most `limit` runs at once, started in the items' order. A run that throws stops new starts
  and rejects (callers that must go on catch inside `run`). Once `signal` is aborted no item
  starts; the running ones end on their own (each run hears the signal itself), and the
  result has no entry for the items that never started.
- `batchLimit(cores?, memoryGb?)`: how many files at once: half the cores
  (`navigator.hardwareConcurrency`), at least 1 and at most 4, and at most half the memory in
  GB where the browser reports it (`navigator.deviceMemory`, Chromium only; a rounded value,
  so a 2 GB phone gets 1). This machine (20 cores, 32 reported) gets 4. A 24-megapixel picture holds about 100 MB of pixels
  a copy, so four at once stay well within a tab's memory.
- The build's compressed sizes (`apps/web/config/compressed-sizes.ts`) use the same
  `mapLimited`; the copy there is deleted.

### Which batches run in parallel

- **Batch convert** (conversions.md 10.3): pictures through the picture batch, and files that
  are skipped before they open, run in up to `batchLimit()` lanes. Files that open in a
  hidden editor (a frame or a page container: DOM, layout and the editor's memory; only one
  host exists at a time) and pictures → PDF (PDFium's WebAssembly, one instance on the page)
  run one at a time in one page lane, beside the picture lanes.
- **Batch images** (conversions.md 4, `convertPictures`): up to `batchLimit()` files at once
  (`concurrency` option; the Image tab's Batch dialog and Batch convert both use it).
- **The format worker** (image-editor.md, AVIF out): a pool of up to `batchLimit()` workers
  (`src/formats/run.ts`); a request goes to an idle worker, else a new one while under the
  limit, else the least busy. The first worker is kept as before; the others close after 10 s
  without work, so an editor that converted a batch does not keep four workers.
- **Stay serial**, with the reason:
  - the PDF editor's batch (Bates numbers run on from file to file in input order; PDFium
    runs on the page);
  - design Bulk create (`file.bulk`, the agent op `bulkCreate`): one model operation in
    memory that takes milliseconds; its pages then render in the editor's own DOM;
  - the CLI's batch convert: its routes run on Node's main thread, so a pool would only
    interleave them (a worker-thread pool is a later step, measured first);
  - every hidden-editor export (above).

### Progress, Cancel, errors

- Progress "{current} of {total}" counts the files started, so it only grows and ends at the
  total; the name is the file that started last. Each start still paints before that file is
  read (`nextPaint`; shell.md, Long actions).
- Cancel: no file starts after it; a running hidden editor is disposed at once (as before),
  running pictures finish, and nothing is exported.
- One file's failure is listed with its reason and the others go on. Results, skipped files
  and notes are in the input order, and output names are made unique in the input order, so
  a parallel run gives the same ZIP as a serial one.

### Acceptance

- Unit (`packages/platform/tests/map-limited.test.ts`): `results come in the input order`,
  `no more than the limit run at once`, `a throw stops new starts`, `an aborted signal starts
nothing more`, `the batch limit is half the cores, at most 4, and fits the memory`.
- Unit (`packages/image-editor/tests/batch.test.ts`): `pictures convert in parallel up to the
limit and come back in input order`, `one unreadable picture does not stop the others`,
  `Cancel stops after the current file` (no file starts after Cancel).
- Unit (`apps/web/tests/convert-runner.test.ts`): `pictures convert in parallel while hidden
editors stay one at a time`, `results and skipped files keep the input order in a parallel
run`, and the existing tests (one host at a time, Cancel, progress).
- Unit (`packages/image-editor/tests/format-pool.test.ts`): `format requests spread over
several workers up to the limit`, `a crashed worker rejects only its own requests`.
- E2E (later, Chromium): `e2e/web/batch-convert.spec.ts`, `e2e/web/image-batch.spec.ts`.

### Measured
