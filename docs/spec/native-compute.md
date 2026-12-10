# Native compute

## Multi-core batch (owner, 2026-12-05; pulled forward 2026-12-10)

Batch operations process files in parallel where the work leaves the page's thread (a worker,
the browser's own image decoder and encoders); work that needs the page (a hidden editor's
DOM, the one PDFium instance on the page) stays one file at a time. This is the web build's
path, so the desktop app gets it too; no native code.

### The shared helper (`@gladoffice/platform/map-limited`)

- `mapLimited(items, limit, run, { signal?, weigh?, budget? })`: each item's result in the
  items' order, with at most `limit` runs at once, started in the items' order (a limit that
  is not a positive number is 1). A run that throws stops new starts and rejects (callers that
  must go on catch inside `run`). Once `signal` is aborted no item starts; the running ones
  end on their own (each run hears the signal itself), and the result has no entry for the
  items that never started. With `weigh` (a file's bytes) the running items' weights stay
  within `budget` (`BATCH_BYTES`, 64 MB, by default): items are admitted in order, and an
  item heavier than the budget waits until nothing runs and runs alone, so a few large files
  (layered PSDs, big TIFFs, read whole before they decode) never decode side by side
  (review B-P2a, 2026-12-10).
- `batchLimit(cores?, memoryGb?)`: how many files at once: half the cores
  (`navigator.hardwareConcurrency`), at least 1 and at most 4, and at most half the memory in
  GB where the browser reports it (`navigator.deviceMemory`, Chromium only; a rounded value,
  so a 2 GB phone gets 1); where it is unknown (Firefox, Safari, so possibly a phone) at most 2.
  This machine (20 cores, 32 reported) gets 4. A flat 24-megapixel picture holds about 100 MB
  of pixels a copy; larger inputs are held back by the bytes budget above.
- **Pool sizes**: `workerCount({ cores, memoryGb, jobMb, coreShare, spareCores, memoryShare,
max, unknownMemory, jobs })` is the one rule every pool uses: the cores it may use, the
  memory it may take at `jobMb` a job, the cap (4) and 2 where the memory is unknown.
  `batchLimit` is `workerCount` with half the cores and 2 GB a file; OCR's `ocrPoolSize`
  (Multi-core OCR) switches to it at the merge with a core kept, a quarter of the memory and
  its measured MB a worker (`map-limited.test.ts` pins both). Pools do not see each other:
  OCR in one tab and a batch in another each size themselves.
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
  - every hidden-editor export (above).
- **The CLI's batch convert** (conversions.md, Batch convert in the CLI and MCP): up to
  `batchLimit(availableParallelism(), freemem() in GB)` files at once, each in a Node worker
  thread (`packages/cli/src/commands/convert-pool.ts`). A worker loads the convert module once
  and converts one file at a time with its own engines (the spreadsheet engine's WebAssembly,
  PDFium, the docx engine), so no engine instance is shared between files that run at once and
  no route has to stay serial for one; a Word or Excel PDF starts its own headless browser per
  file, as before, so those weigh at least half the bytes budget (`jobWeight`: PDF, JPEG, WebP,
  AVIF and video targets, and JPEG, WebP, AVIF, BMP, design and SVG sources): at most two
  browsers run at once. A worker runs each file as one command of its own (`withWrites`,
  `withOpenScope`, as `cli.ts` does): an output found missing is created only while it is
  still missing, so two files that run at once never overwrite one output (the second is
  refused with `output_exists`, as one at a time), and the files a worker wrote go back with
  its answer into the command's own list (`noteWritten`), so an HTTP MCP client gets a link
  to each (review B-P1). Names, the `--json` report (`converted`, `skipped`, `files`), the exit code
  and `status: partial` are the same as one at a time: targets and unique names are planned
  in input order before any file runs, and results are reported in input order. A worker that
  crashes or ends (its `error` or `exit` event) fails only its own file
  (`conversion_failed`); the others go on (review B-P2b). A refusal keeps
  its code, message, suggestion and detail across the thread. `GLADOFFICE_CONVERT_JOBS` sets
  how many (1: one at a time in the CLI's own thread). Workers start only from the built
  module (`dist/lazy-commands-convert-run.mjs`); run from the TypeScript source (the unit
  tests) the batch is one at a time. The progress line on stderr counts the files started.

### Progress, Cancel, errors

- Progress "{current} of {total}" counts the files started, so it only grows and ends at the
  total; the name is the document converting in a hidden editor while one does (its export's
  percent stays under its name as pictures start beside it), else the file that started last
  (review B-P3b). Each start still paints before that file is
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
several workers up to the limit`, `a crashed worker rejects only its own requests`;
  (`batch.test.ts`) `a picture over the bytes budget converts alone`; (`map-limited.test.ts`)
  `the weights in flight stay within the budget and a heavier item runs alone`, `a limit that
is not a number runs one at a time`.
- Unit (`packages/cli/tests/convert-pool.test.ts`): `the report keeps the input order when
files finish in another order`, `a worker's answer and error reach the batch as the file's
result`, `two files that run at once never overwrite one output, and the written files are
reported`, `a picture or a Word PDF weighs at least half the bytes budget: two browsers at
once`, `the worker pool runs up to its size at once and a crashed worker fails only its file`
  (a worker that exits fails its file too, and its files reach the command's list); `packages/cli/tests/convert-batch.test.ts` unchanged.
- Built package (`packages/cli/tests/dist-convert-pool.test.ts`, runs dist/): `a worker
converts its file and never runs the command line itself`, `an HTTP MCP client gets a download
link for every file the workers wrote` (fails without the written files sent back, B-P1).
- E2E (later, Chromium): `e2e/web/batch-convert.spec.ts`, `e2e/web/image-batch.spec.ts`,
  `e2e/web/batch-convert-dialog-exports.spec.ts`.

### Measured (2026-12-10)

Batch convert's runner (`convertFiles`) in headless Chromium against the dev server, 20 PNG
photos of 1200 × 900 with noise, serial (`concurrency: 1`, as before) and parallel (the
default, 4 here) alternating so both see the same load; this machine has 20 cores, and other
agents kept its load at 25–58 (the load average at each run's start is noted). Milliseconds:

| Target                       | Serial, 3 runs (load)                 | Parallel, 3 runs (load)               | Speed-up |
| ---------------------------- | ------------------------------------- | ------------------------------------- | -------- |
| AVIF (format workers)        | 97,761 (38), 62,663 (58), 71,217 (30) | 32,501 (53), 18,060 (34), 16,224 (30) | 3.0–4.4× |
| JPEG (the browser's encoder) | 1,621 (29), 1,462 (28), 1,551 (28)    | 976 (29), 890 (28), 1,131 (28)        | 1.4–1.6× |
| TIFF (format workers)        | 2,037 (27), 1,641 (27), 1,780 (25)    | 1,129 (27), 722 (25), 823 (25)        | 1.8–2.3× |

Documents through hidden editors are unchanged (one at a time). The dev server misplaces the
AVIF encoder's WebAssembly (its optimized dependencies), so the measuring script served that
file from `node_modules`; a built preview serves it itself.

The CLI's batch convert, built (`node packages/cli/bin/gladoffice convert … --out <dir>`),
`GLADOFFICE_CONVERT_JOBS=1` (one at a time, as before) and the pool (4 here) alternating;
seconds, the load average at each run's start in brackets. 20 PNG photos of 1200 × 900 with
noise to WebP (the browser's codec, a headless Chromium per file); 10 documents: 4 DOCX → PDF
(a Chromium per file), 3 XLSX → CSV, 3 Markdown → DOCX. The `--json` reports of both are the
same but for the folder name.

| Batch        | One at a time                                           | Pool, before the two-browser cap | Pool, two browsers at most |
| ------------ | ------------------------------------------------------- | -------------------------------- | -------------------------- |
| 20 pictures  | 81.9 (66), 57.6 (68), 105.7 (59), 82.0 (90), 104.9 (84) | 36.0 (62), 27.8 (51), 26.8 (78)  | 48.8 (77), 39.0 (88)       |
| 10 documents | 21.1 (62), 23.1 (61), 22.8 (61), 29.8 (50), 31.2 (85)   | 11.1 (58), 12.8 (60), 17.2 (65)  | 26.5 (72), 21.6 (90)       |

The pool is kept for every route: it helped both batches, also with the browsers capped at two
(the review's memory limit, B-P2a), at a load of 50–90 from other agents; with fewer
browsers at once the documents gain least, as their time is the browsers'.
