<!-- SPDX-License-Identifier: Apache-2.0 -->

# Quality

## Tests

| Level           | Tool                                  | Where                        | Runs                           |
| --------------- | ------------------------------------- | ---------------------------- | ------------------------------ |
| Unit            | Vitest                                | each package's `tests/`      | `bun run test:all`             |
| Engine fidelity | Vitest and fixtures                   | engine packages, `fixtures/` | `bun run test:all`             |
| Browser E2E     | Playwright: Chromium, Firefox, WebKit | `e2e/web/`                   | against a preview on port 4174 |
| Build checks    | Node scripts                          | `tools/check-*.mjs`          | after every web build          |

- **Test-driven.** A behaviour change starts with a failing test named after the spec's
  acceptance line.
- **Shared-package gates.** Root test and typecheck commands include extracted
  shared packages, including `@gladoffice/markdown-docx`; moving code out of an app
  must not remove its checks from the workspace validation path.
- **Fresh-checkout templates.** Template tests generate translation shards before Vite
  transforms their imports, using the same plugin as the web build and dev server.
  Acceptance: `a template opens in the reader’s language from the bundled shards`
  passes without an existing `packages/templates/generated/translations` directory.
- **Temp folders are removed.** A test or tool that makes a folder in the OS temp dir
  removes that exact folder again (`afterAll`, `onTestFinished`, node:test `after` or
  `try`/`finally`): leaked site builds of thousands of files each once filled the temp file
  system's inodes and stopped every run on the machine. Acceptance: `every test and tool
that makes a temp folder removes it` (`tools/tests/temp-dirs.test.mjs`). An engine package's tests, which are
  upstream's, share one folder that `tools/vitest-temp.mjs` removes. So does the code
  for its own folders: the stdio MCP server removes its scratch folder when the client
  closes stdin or on SIGINT or SIGTERM (`the stdio MCP server removes its scratch folder
when the client closes stdin`), and the diagram browser asks Chrome to quit before it
  kills it, so Chrome removes its own `com.google.Chrome.*` folder.
- **No weakened tests.** A test that has to change gets a reason in the commit message.
- **First-open downloads.** Slow-connection browser tests enable network throttling
  before navigating to Home, so nothing the page fetches can fill the browser cache at
  unrestricted speed. On a first visit in a browser tab Home never fetches Sheets code
  before Sheets opens (shell.md, No editor before the first open: the idle preload adds
  Sheets only once this browser used it), so however long a loaded machine keeps the
  test there, opening Sheets still downloads all its files. The throttle (1 MB/s) keeps
  Sheets' compressed opening files downloading for several seconds. Acceptance: `a slow
first open shows a download bar that advances and is gone at mount`
  (`e2e/web/editor-download.spec.ts`).
- **Clipboard round trips.** Tests use the real clipboard API with supported browser
  permissions; Firefox uses its native async-clipboard testing preference. Clipboard
  methods are never replaced with mocks.
  Acceptance: `a citation in a Docs answer selects the cited paragraph; Copy reply
copies it`, `Docs phone Paste Special applies real clipboard text and undoes it`.
- **Privacy without hosting policy.** Browser privacy tests remove the host document's
  CSP response header and block service workers, so the production preview tests the
  editors' own handling of external content. A control image must reach the local
  external-origin server before paste and document-import checks assert zero requests
  and connections. Acceptance includes `pasting HTML into a document requests nothing
from another origin`, `an opened workbook requests nothing from another origin`, and
  `the HTML preview requests nothing from another origin`.
- **Corpus acceptance.** Word, workbook and PDF corpus runs write their optional report
  before asserting that there are no crashes, timeouts or unedited/edited round-trip
  differences. A failing run names the affected files even without `CORPUS_REPORT`.
  Password-protected PDFs remain a separately counted skip. Regression tests invoke
  the actual corpus suites with real input files and check their process results:
  `docx corpus fails unreadable files after writing the failure report`,
  `workbook corpus fails unreadable files after writing the failure report`,
  `pdf corpus fails unreadable files after writing the failure report`,
  `docx corpus accepts a preserved file and edit`,
  `workbook corpus accepts a preserved file and edit`, and
  `pdf corpus accepts a preserved file and edit`.
- **Worktree isolation.** `lint ignores nested worktrees and still checks authored source`:
  root lint excludes `.claude/worktrees/` and resolves TypeScript configuration from
  its own checkout. Parallel checkouts must not change the result of `bun run lint`.
- **Validator dependencies.** A root `bun install` supplies the JavaScript dependencies
  of `tools/ooxml-validate`; they must not rely on an undeclared transitive dependency.
  The existing `ooxml-schema` and `schema-safe-patches` suites exercise this gate.
- **Dependency security updates.** Toolchain overrides preserve their callers' APIs.
  Acceptance: `lint globs preserve excessive nesting as literal text`,
  `lint globs expand long comma lists without exhausting the stack`,
  `lint globs stop rewriting excessive closing braces`,
  `lint globs still select TypeScript and Svelte source files`,
  `CSS source maps reject excessive indexed offsets before processing mappings`, and
  `PostCSS preserves original source locations when rewriting CSS`.
  KaTeX is shared by the Markdown preview, Tiptap and Mermaid; dependency updates
  preserve local fonts, diagrams and editable Word equations. Acceptance:
  `math rendering ignores inherited trust settings`,
  `markdown formulas render with self-hosted fonts`,
  `mermaid diagrams render as images; a broken one shows its error`, and
  `a Markdown file exports as a Word document with editable equations`.
- **Conversion matrix.** Every `gladoffice convert` route (`ROUTES`) runs on a small real file
  from `e2e/fixtures/conversion-matrix/` (its README says how each was made) and its output
  is checked on its own terms: the zip and every XML part parse, the EPUB's OPF and spine
  resolve, and the key content survives (a heading, a table cell, a picture, the counts).
  A route added to `ROUTES` without a row fails. Acceptance: `every ROUTES pair has a row`
  and one test per route (`packages/cli/tests/conversion-matrix.test.ts`, in
  `bun run test:all`); conversions.md, CLI matrix. The browser matrix's viewers section
  (`e2e/web/conversion-matrix/viewers.ts`, with independent readers in `viewer-checks.ts`
  and sources in `e2e/fixtures/conversion-matrix/viewers/`) takes one pair per viewer and
  target family of the E-book, Archive, Font, Email, Calendar, Notebook, Video and 3D
  viewers, Audio, Image (Save As, Open with, Batch convert) and Code & Text's encodings,
  and opens outputs again in the app. The office section (`e2e/web/conversion-matrix/office.ts`,
  readers in `checks.ts`, sources in `e2e/fixtures/conversion-matrix/office/`) takes Docs,
  Sheets, Slides, Design, PDF and Code & Text through Save As, the Export menus and dialog,
  the PDF ribbon, Combine and Open with; its OOXML outputs are schema-checked where
  `xmllint` is installed (`tools/ooxml-validate`). Both sections run in one spec,
  `e2e/web/conversion-matrix.spec.ts` (`conversion-matrix/index.ts` joins them), in the
  final build's E2E run on Chromium with one worker, against a build made with
  `GLADOFFICE_CONVERT_DIR`: the office converter's cases (`@converter`) are skipped
  without it, and each loads a LibreOffice module of tens of MB. `GLADOFFICE_MATRIX_QUICK=1`
  leaves out the `@slow` cases (video, Design exports). A case another line of work still
  has to fix is marked `expectedFailure` (`test.fail`), naming that fix, so the run flags it
  once the fix lands.
- **Parity suite.** The `e2e/web` cases present at tag `legacy-web-v0` are the parity
  suite. They keep passing, with only selector changes, through every phase.
- **Timing under load.** A performance budget in a unit test measures the test process's
  CPU time (`process.cpuUsage()`; Vitest's forks pool runs one file per process), not wall
  time, which other processes stretch; a wall-clock budget, in a unit test or an E2E spec,
  goes through `expectBudget`, checked only in CI or on an idle machine, and any other time a
  test compares is a wait, a count, a ratio within the run or a hang guard
  (docs/testing/e2e.md, Timing in tests; `bun run check:timing-asserts`). A test waits for every lazy chunk it starts (a
  chart renderer, a dialog body) before it ends, so no load outlives its file's
  environment, and a long sweep is split into one test per step so each step has the
  whole time limit.
- **File-menu actions.** One data-driven suite clicks every File-menu entry of every
  editor and viewer (Docs, Sheets, Slides, Design, Website & App, PDF, Code & Text, Music,
  Image, Audio and the ten viewers), every Save As type and every Export design format, and
  checks the result its spec gives: a download with the right file name and first bytes, the
  file picker, a new tab, the right dialog (whose confirm button then produces the file or
  calls Print), Print, a status message, and no page error. It reads the entries from the
  menu at run time: an entry, a Save As type or an Export format without a case fails, and a
  case not marked optional fails when its entry is missing (a browser may offer fewer
  encoders). For a long action, Chromium runs it with the CPU slowed 4x and checks, in
  animation frames, that a busy state (`aria-busy`, a progress bar or a new status text) is
  painted after the click and before the file arrives (shell.md, Long actions give
  immediate, visible progress): the order of events, never a wall-clock limit. It runs in
  Chromium, Firefox and WebKit after every final build, beside the other E2E suites.
  Acceptance: `every File entry of <editor> does what its spec says`
  (`e2e/web/file-menu-actions.spec.ts`).

## Malformed files

What protects the app when it opens a broken or hostile file (inventory of 2026-10-25).
The shell refuses a file before its editor reads it when it is larger than 256 MiB (Code & Text),
1 GiB (PDF) or 64 MiB (Music; a zipped score is left to the limits of its reader), and says the
limit in the tab's failure panel (`refusedForSize`, 2026-12-30; `a file past what its editor can
open is refused before the editor loads`, `apps/web/tests/workspace-opening-progress.test.ts`);
other kinds have the caps below;
an editor's mount error or `onOpenFailed` becomes the tab's failure screen, and so does an
opening still under the loading screen after three minutes, whatever it waits for
(`watchOpening`, 2026-12-31). Nothing is stopped or refused by that: a file that opens after all
removes the panel, and a prompt or the editor's own progress, which lift the loading screen, are
not timed (`an opening that never ends gets the failure panel, and one that ends after all removes
it`, `apps/web/tests/workspace-opening-progress.test.ts`). Docs, Sheets,
PDF, Design and Slides run in same-origin `editor.html` iframes, Code & Text and Music in
the shell page, so a parse on any of their page threads freezes the whole window. Music checks a
long .gladmusic file (from 100 KB) in its import Worker for that reason (`a long .gladmusic file is
checked in the Worker, a short one on the page`, `apps/music/tests/import-export.test.ts`).

A Word file whose list part (`word/numbering.xml`) ends in the middle opens with its text and the
lists that are whole, and a notice; a save writes that part whole again and keeps the rest
(`packages/docx-engine/src/glad/cut-lists.ts`; `opens with its text and the lists that are whole, and
says so`, `a save writes a whole list part and keeps everything else`). A main part without a body
stays refused.

A small zip read whole goes through `@gladoffice/platform/unzip-capped`: the whole central
directory is checked against its caps (each entry, the total, the count) before any entry
is expanded, and each entry must expand to exactly the size it declares, never cut short
or past it (`packages/platform/tests/unzip-capped.test.ts`: `every entry is checked against
the caps before any entry is expanded`, `an entry that inflates to more or fewer bytes than
it declares is refused, never cut`). The entry count is capped from the end record before
any name is read (`the entry count is capped from the end record before any name is read`),
and an entry is inflated 4 KiB of input at a time, stopping as soon as it passes its claim
(`an entry that declares too little stops inflating just past its claim`) or its DEFLATE
stream ends; compressed bytes left after that end are refused (`a DEFLATE stream that ends
before its compressed extent is refused, and not read on`).

The directory is read once, the way JSZip (the docx and pptx engines' reader) reads it, by
`readCentralDirectory` in `@gladoffice/zip-gate`, which the zip bomb gate and `unzipCapped`
share (retro-hardening review r2, 2026-12-03). ZIP64 is read, under the same caps: counts,
sizes and offsets from the ZIP64 end record and each entry's ZIP64 field, switched on by any
of the six end-record markers JSZip takes. Refused, because JSZip could then read other
records than the ones checked: an end record or locator that is not the last of its
signature in the file, a locator not just before the end record, a ZIP64 record not where it
points or with extensible data, a classic field without its marker that differs from the
ZIP64 one, another disk, a per-disk count that differs from the total, a directory that does
not end where the end records start or holds bytes past its counted records, an end record
whose comment runs past the file (the spreadsheet engine's reader would fall back to an
earlier end record: another archive; `refuses an end record whose comment runs past the file,
as JSZip does`), and a ZIP64 value from 2^31 up. fflate's `unzipSync`, which reads templates and compressed MusicXML
after the gate, follows a locator whatever the end record says and reads an entry's ZIP64
field only in a ZIP64 archive, so inconsistency is refused rather than reconciled (r3,
2026-12-03): a locator before an end record without a marker, an entry ZIP64 field in an
archive without ZIP64 end records, two such fields, and a field that does not hold exactly
the values its record marks with 0xFFFFFFFF (0xFFFF for the disk), in APPNOTE order:
uncompressed size, compressed size, local offset, disk. A field with only the two sizes and
an ordinary 32-bit offset, as Go's `zip64.zip` and `zip64-2.zip` are written, opens (r4,
2026-12-03; `opens an ordinary ZIP64 entry that moves only its sizes, as Go's zip64.zip
does`, `a ZIP64 entry that moves only its sizes opens, and as fflate reads it`). A
directory entry (a name ending in `/`, or the DOS directory attribute 0x10 in its external
attributes, which JSZip also takes as a directory; `takes an entry with the DOS directory
attribute as a directory, as JSZip does`) declares 0 uncompressed bytes and inflates to
nothing, or is refused
(`refuses a directory entry that declares any uncompressed bytes`): fflate allocates what
any entry declares. A local header that differs from
its central record in name, flags or method is refused too: JSZip opens the local name. Only the data-descriptor and UTF-8 flag bits (3 and 11) may differ, as real writers do (owner decision, 2026-12-03; `tolerates the data-descriptor and UTF-8 flag bits differing between the two records`). The
gate caps the part count, directory entries included, from the end record before it reads
any record (`packages/zip-gate/tests/glad/zip64.test.ts`; `packages/platform/tests/unzip-capped.test.ts`:
`a small zip written as ZIP64 opens within the same caps`, `a directory with records past
its count, or another count on this disk, is refused`).

The spreadsheet engine reads the same bytes in Rust: its own readers, calamine and IronCalc
share one `zip` crate (9.1 or later since 2026-12-23; before, three versions of it), which goes
by the central directory and never extracts to disk. A workbook the page and the engine could
read as two is refused by the gate, or both read the same parts
(`apps/sheets/tests/zip-readers.test.ts`).

| Kind                                    | Parser (where it runs)                                                                                                                                                                                     | Protections                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| docx, docm, dotx                        | `parseDocx` (`@gladoffice/docx-engine`) in a Web Worker (`apps/docs/src/renderer/parse-off-thread.ts`); format check and macro probe on the page                                                           | zip-gate's metered inflate (10,000 parts, 256 MiB a part, 512 MiB in all; owner decision 2026-11-13), on the same central directory JSZip reads (one with more records than it counts, or that does not end where the end record starts, as with prepended bytes, is refused); fast-xml-parser's 100-tag nesting cap (100,000 for tables, which model 8 levels); no DTD entities; a chart's embedded workbook passes zip-gate before it is patched (acceptance `a chart workbook whose sheet inflates past its declared size is left alone`); a crashed worker fails the open with no inline retry; no timeout                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| xlsx, xlsm, xltx                        | the Rust engine (`packages/xlsx-wasm`) in a dedicated worker                                                                                                                                               | 128 MiB input, 64 MiB an entry, 256 MiB expanded, 10,000 entries, actual inflated lengths checked; a 180 s timeout kills the worker; streaming mode past 250,000 cells                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| csv, tsv                                | `decodeCsvBuffer` on the page, then the engine's `open_csv` in the worker                                                                                                                                  | row and column caps in the engine (`MAX_CSV_ROWS`, `MAX_CSV_COLUMNS`); no size cap before decoding                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| xls, ods, xlsb, doc, odt, rtf, ppt, odp | LibreOffice WASM in a hidden frame (`packages/office-convert`), calamine for xlsb                                                                                                                          | a "stopped responding" quiet timeout                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| pptx, pptm, ppsx, potx                  | `importPptx` (`@gladoffice/pptx-artboard`, over `pptx-engine`) in a Web Worker (`importPptxOffThread`), with its progress after each slide                                                                 | zip-gate as for docx; groups nest at most 64 deep with a shared descendant budget; the worker is stopped after three minutes without another slide read (`a quiet limit counts from the last progress`); parts stored uncompressed are views of the file, not copies (`a picture of a package given as %s is a view of the file, and saves as it was`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| pdf                                     | PDFium WASM (`apps/pdf/src/engine/pdfium`) on the PDF page thread, which holds the document; pages are drawn and searched in a PDFium worker's read-only copy (editors/pdf.md, PDFium off the page thread) | password and security errors have their own dialogs, others an error dialog; render size capped per page (`MAX_RASTER_PIXELS`); the text layer's own reader (`text/pdfdoc`) inflates a FlateDecode stream to at most 64 MiB, else reads it as unreadable (acceptance `a FlateDecode stream that inflates past 64 MB reads as unreadable, never held whole`); the outline is read to 10,000 bookmarks and 64 levels, and an outline past them is never rewritten (acceptance `an outline past the read limits is read in part and never rewritten from that part`), nor is one written that would be (acceptance `an outline past the read limits is never written, and the old one stays`); the bookmarks panel shows an edit once the file holds it, and a refused edit says why (`panels.bookmarkOutlineTooLarge`, owner decision 2026-12-03); a 200 MiB warning, 1 GiB at most; no timeout. Until 2026-11-24 PDFium had no worker at all; a render of 30 to 300 ms and the re-render after every operation then froze the window (worker audit P1 to P3), so drawing and search moved to the worker while the open and the edits stay here, where every engine read needs the document |
| md, html (Docs)                         | `importMarkdownFile` / `importHtml` (Tiptap, marked) on the Docs page thread                                                                                                                               | raw HTML in Markdown refused; HTML parsed detached (no scripts, no requests); no size cap, no timeout                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| md, txt, code (Code & Text)             | `decodeText`, CodeMirror, `marked` + DOMPurify preview on the shell page                                                                                                                                   | non-text refused; the preview is a sandboxed frame with a CSP; 256 MiB                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| .glad                                   | `readGlad` + `parseGladOfficeFile` (`packages/artboard`) on the Design/Slides page thread                                                                                                                  | `unzipCapped` (20,000 entries, 1 GiB an entry, 2 GiB in all; the stored `mimetype` first); hand-written schema check, unknown fields dropped; groups nest at most 64 deep                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| .gladmusic, MusicXML, .mxl, MIDI, ABC   | `@gladoffice/music-core` on the shell page; the others and .gladmusic from 100 KB in a short-lived Worker                                                                                                  | zod schema and reference checks; MusicXML refuses DTDs and entities, nests at most 100 tags; .mxl through zip-gate; MIDI at most 64 tracks, 4,096 bars and 200,000 notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

The CLI and MCP server read the shared ZIP directory through a file descriptor and apply
the format's limits, path checks and compression-ratio limits (`packages/cli/src/limits.ts`)
alongside their upload caps.
Each deflated part of a docx, xlsx or pptx family file is capped at its declared size, so
a lying header is refused as zip-gate refuses it in the app (security review 2026-11-13; acceptance `refuses a part that inflates past the size it declares (a
lying header)`). Its EPUB reader passes zip-gate first and reads XML (container, package
document, chapters) only up to 16 MB a part (65 MB of XML took over 2 GB; acceptance `an
EPUB whose package document is over 16 MB, or whose entries lie about their size, is
refused`).

**Fuzz smoke run.** `node tools/fuzz-smoke.mjs` mutates small fixtures from the repository
(byte flips, truncation, an empty file, a zeroed block, a garbage tail; for zips a
corrupt entry, forged huge and tiny declared sizes, a broken central directory, 12,000
parts, XML nested 1,000 and 100,000 deep, billion-laughs entities, an honest 400 MB part
and the same part declaring 4 KB; for PDF page-tree loops, a huge `/Count`, nested
arrays and dictionaries, a 400 MB Flate stream, a giant page, an XObject cycle; deep
Markdown, HTML and JSON; very wide, tall and quoted CSV; MIDI with forged headers and
2,000,000 notes; since 2026-11-13 also ABC, the archive viewer (zip, tar, tar.gz, gz, 7z:
3 GB gzip bombs, honest and lying, 600 MB zip entries, 60,000 tar entries, path
traversal), EPUB and FBZ, fonts (TrueType, OpenType, WOFF2: forged table counts and
offsets), eml (20,000-deep multiparts, 50,000 parts, 32 MB headers), msg, ics (`RRULE`
storms, 100,000 events), vcf, notebooks, and the Image editor's PSD, TIFF (directory
loops, huge counts and sizes), HEIF, TGA and RAW decoders; `tools/fuzz-smoke/README.md`).
It bundles `tools/fuzz-smoke/open.mjs`, which opens a file with the
web app's parser for its kind (jsdom stands in for the DOM), and runs every case in its
own Node process with a 30 s limit and a 2 GiB RSS limit (RSS is read on Linux only;
elsewhere V8's heap limit applies), four at a time. An Error from the opener is the
expected refusal; a hang, a memory blow-up, a crash, an exception outside the open call
or a thrown non-Error is a finding, a stack overflow or a case over 5 s a warning. About
330 cases take two minutes on 20 cores. Options: `--kinds docx,pdf`, `--random N`
(byte-flip cases per seed, default 6), `--seed`, `--jobs`, `--timeout` (seconds),
`--rss` (MiB), `--report out.json`, `--keep` (keeps the cases under
`node_modules/.cache/gladoffice-fuzz-smoke/`). It is a smoke run for a release, not a CI
gate. A fixture that does not open undamaged is an error of the run: the PDF opener once
called a function that was gone, and every PDF case passed as refused.

**Fuzz campaign.** `node tools/fuzz-campaign.mjs` damages ordinary fixtures a little (one to
three changes a file: an attribute, an element, a number, a PDF object, a package's part, now
and then raw bytes), so that most of them still open, and works until its minutes are up.
What opens is saved and opened again, and must hold the same: a glad file and a score all of
it, a PDF its pages and the text of the first three, an SVG its kinds of objects. An EPUB and a
CSV are only opened. Kinds: docx, xlsx, pptx, pdf,
glad, svg, music, midi, musicxml, epub, archive and csv. Case n of a seed is always the same
file (acceptance `case n of … is the same file every time`). A fault is a crash, a hang over
the limit, memory over the limit, an exception outside the open call, an entry of an archive
outside its folder, or a copy that differs; an error message is none. Each fault is confirmed
in a fresh process, and its file is kept. The Office files that opened go on to
`tools/roundtrip`, which edits, saves and opens them again.

Fixed after the first run (2026-10-25): docx tables nested 10,000 levels deep took 25 s
(fast-xml-parser built a path string per tag; `jPath: false`), acceptance
`a 20,000-level table opens in well under the time limit`; a .glad file with groups
nested 100,000 deep overflowed the stack; an 8 MB MIDI file with 2,000,000 notes took
over 2 GB. Open findings are in `TODO.md`: Markdown emphasis runs are quadratic in
`marked` (60 KB took 34 s on the page thread), deeply nested lists and 600 KB of
unclosed HTML paragraphs take seconds to tens of seconds and gigabytes, and an honest
400 MB XML part (400 KB zipped) passes zip-gate and exhausts memory or time: in a docx
(the parse worker), a pptx (the import worker) and a .mxl (on a page thread). Deep HTML only hangs in
jsdom, whose parser has no nesting cap; browsers cap the tree the HTML parser builds.

## Media in memory

Design of 2027-01-01 for TODO.md, "Stream media parts lazily"; step 1 is built, the others are not.

In the artboard's document (Design, Slides, Web, Video, Whiteboard) every picture, sound, clip, 3D
model, font and script of the file is a base64 `data:` URL in a field such as `src` or `poster`. The
text is a third longer than the bytes, and the file's own bytes stay in memory beside it, as a save
goes onto them.

**What it costs**, from `PB001-Input2.pptx` of the local corpus (1 slide, 11 media), its pictures
filled up to a file of 103 MB; Node 24, the real importer and save worker, after garbage collection:

|                                                                 | before step 1 | with step 1   |
| --------------------------------------------------------------- | ------------- | ------------- |
| the page: the file                                              | 103 MB        | 103 MB        |
| the page: the document, nearly all of it media (137 MB of URLs) | 145 MB        | 145 MB        |
| the save worker, kept between saves                             | 592 MB        | 502 MB        |
| highest use during the first save, over what was there          | 1,764 MB      | 683 MB        |
| during a later save                                             | 1,633 MB      | 349 to 372 MB |
| a later save, on a busy machine                                 | 47 to 52 s    | 18 to 20 s    |

The worker holds the file (103), the document as opened (137), the one last saved (137) and the file
last written (103). `typical.pptx` (15 slides) filled up to 61 MB goes the same way: 548 to 568 MB
during a later save before, 200 to 205 MB now. Undo costs nothing: its states share the strings. A
picture used more than once costs more: a structured clone writes a string again for every use, so
what a worker sends or gets had one copy for each. Nine of the corpus's 16 decks over 150 KB with
media use some more than once, as every slide shows the pictures of its master (1.1 to 7.1 times
the media's size).

**Who reads and writes the URLs** (at most 108 source files of `packages/artboard`,
`packages/pptx-artboard` and `packages/cli` look into one, in about 165 lines; 82 make one):

|                                                             | reads                                                                                                                                       | writes                                                                                                |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| PowerPoint import (worker)                                  |                                                                                                                                             | `import.ts` (`media`), `media.ts`, `sounds.ts`, `living.ts`, `model3d-element.ts`, `import-raster.ts` |
| PowerPoint save and export (worker, or the page)            | `LoadImage`, `urlBytes`, `sounds.ts`, `living.ts`; `same` compares them                                                                     |                                                                                                       |
| `.glad` open and save (worker; the CLI inline)              | `gladEntries`; the schema's checks by the start of the URL (`glad-schema-types.ts`, `safe-image-src.ts`, `model3d/glad.ts`, `code/glad.ts`) | `readModel`                                                                                           |
| the canvas and a show                                       | `<img>`, CSS `url()`, SVG `href`; `<video>` by `drawableMediaSrc` (a Blob beside the URL, never freed)                                      |                                                                                                       |
| exports (HTML, SVG, PDF, video, Remotion, HyperFrames)      | `inlineBlobImages`, `stripPictures`, `html/assets.ts`; the video worker                                                                     | pictures drawn for the export                                                                         |
| edits: insert, crop, filters, recording, background removal | the picture's pixels                                                                                                                        | `toDataURL`, `bytesToDataUrl`                                                                         |
| the assistant, CLI and MCP                                  | ops take a `data:` URL, an attachment or a path; answers name a picture by type and size                                                    | the same fields                                                                                       |
| copy and paste                                              | `sharedCopy`: through JSON, and a copy in every open editor frame (`BroadcastChannel`)                                                      | the same                                                                                              |
| recovery copies                                             | as a save; storage and offline copies hold whole files, no URLs                                                                             |                                                                                                       |
| My templates, Uploads                                       | `.glad` files as base64; the upload's own URL                                                                                               | the same                                                                                              |

**A small reference in its place.** The field keeps its type, a string: `media:<16 hex>.<ext>`, the
name the medium has in a `.glad` package with another beginning, so that equal media are one.
Beside the model each editor frame has one store, a map from that name to the bytes and the type.
The bytes are a view of the opened file where the part is stored uncompressed there (pictures, MP3
and MP4 are), which costs nothing more, else an array of their own. Two functions read a URL of
either kind, `mediaBytes(src)` and `mediaUrl(src)` (a `blob:` URL made on first use), and one makes a
reference, `keepMedia(bytes, type)`.

- **When a medium is freed.** Not by counting uses, as every edit and undo would have to count
  right. After a save, and when the page is idle, the store drops what no state names: the document, `past`, `future`,
  the text steps, the open gesture, the copied elements and the uploads, each object
  looked at once, since the states share theirs. Its `blob:` URL is revoked with it. The frame's end frees all.
- **Old files and old code.** No format changes: `.glad` and `.pptx` hold what they hold today, and a `data:` URL
  in a document stays valid, in memory too. Code that is not converted gets the document through
  `withDataUrls(doc)`, which puts the URLs back: every export, the ops' answers, the CLI. A copied element
  takes its media along as bytes, as the other frame has a store of its own. A `media:` text in an
  outside file or an op names nothing and is cleared as a foreign address is.

**Steps**, each merged alone. The gains are for the deck above; those of steps 2 to 5 are reckoned, not measured.

1. **A long string once in a message, and no JSON to compare with** (built). `packStrings` and
   `unpackStrings` (`@gladoffice/platform/shared-strings`) send each string of 1,024 characters or
   more as one `String` object, which a structured clone writes once: the import's and the `.glad` read's answer, the `.glad` write, and every message
   to the PowerPoint save worker. A 10 MB picture on 50 slides arrived as 500 MB, now as 10 MB.
   `same` (`save-compare.ts`), which each save asks about the document and every element, walks
   both values instead of writing each as JSON. That JSON was also the limit of a save: over 512
   million characters (one 10 MB picture shown on 40 slides) it failed with "Invalid string length".
   A picture file the worker cannot draw (EMF, WMF, some TIFF) also goes to the page once and is
   drawn once (`a picture file used three times is sent and drawn once, and each use that fails is
  reported`, `packages/pptx-artboard/tests/import-off-thread.test.ts`).
2. **The workers keep what they have.** A save names the strings its worker already holds and sends only the new ones;
   the `.glad` worker knows a medium by its name, not by its base64. Worker 502 → 365 MB, and no 2 × 137 MB for the
   message of each save and recovery copy. With it, copies on the page that still go
   through JSON or `structuredClone`: `sharedCopy`, Resize, `pictureSlots`, `masters/derive`. About 150 lines.
3. **One way to read a URL.** The 108 files go through `mediaBytes`, `mediaUrl` and a type check. No gain by
   itself; about 165 lines touched in every part of the artboard.
4. **Clips, sounds and 3D models become references**, then **5. pictures**. Page 145 → about 10 MB, worker
   365 → about 230 MB. Only then does reading parts of a package on demand gain anything.

**Recommendation.** Step 2 is worth doing next. Steps 3 to 5 are not worth it now: they touch every reader of a
picture, clip and font to save 1.3 times the media's size on the page and once more in the worker.
Take them up when a real deck fails with steps 1 and 2.

Acceptance: `a long string used in many places crosses to a worker once, and every place has it
back`, `bytes, maps, shared objects and odd keys cross as they are`
(`packages/platform/tests/shared-strings.test.ts`), `a picture on many slides comes from the import worker
once` (`packages/pptx-artboard/tests/import-off-thread.test.ts`), `a picture on many slides goes to the save
worker once a message, and is saved once` (`packages/artboard/src/pptx/pptxSaver.test.ts`), `a picture on many
pages goes to the .glad worker and back once` (`packages/artboard/src/export/glad-off-thread.test.ts`), `a deck
whose pictures as JSON are longer than a string can be still compares`, `says what the sorted JSON of both
says` (`packages/pptx-artboard/tests/save-compare.test.ts`).

## Property tests

The fast-check suites live in `tests/properties.test.ts` in sheets-core, platform,
viewer-calendar, zip-gate, markdown-docx, music-core and apps/code, and in
`apps/svg/src/io/svg-properties.test.ts`. They compare reopened files and displayed
values with the original data or an independent calculation. A
"known fault" comment stands where a generated case is left out because it still fails.
The shared seed is 20261230 (`tools/testing/properties.ts`). For a longer run from a package, use
`PROPERTY_RUNS=20000 PROPERTY_SEED=20261230 node ../../node_modules/.bin/vitest run --maxWorkers=1 tests/properties.test.ts`
with the SVG path substituted there. Each property runs for at most two minutes.
Random edits of whole Word, Excel and PowerPoint files are a tool started by hand
(`tools/roundtrip/README.md`, Random edits).

## Mutation samples

Stryker changes one operator or value at a time and runs the package's tests: a change no test
notices is a gap in the tests. It is a sample taken by hand, not a dependency and not in CI: a
throwaway clone, `@stryker-mutator/core` and its vitest runner (Apache-2.0) installed outside it,
one worker, `coverageAnalysis: perTest`, `ignoreStatic`, and `PROPERTY_RUNS=10`. About 500
changes took an hour and a half on a busy computer.

| 2026-12-30, before the tests it led to            | Noticed | Not noticed |
| ------------------------------------------------- | ------- | ----------- |
| `packages/platform/src/region-number.ts`          | 100     | 109         |
| `packages/zip-gate/src/glad/central-directory.ts` | 336     | 96          |
| `packages/zip-gate/src/glad/gate.ts`              | 38      | 25          |

The region reader's tests were in sheets-core, which the run did not count; it has its own now.
The ZIP gate had no test for a directory entry that declares nothing and carries data, a second
ZIP64 field, a plain archive on several disks and the cap on a file's directory; it has now. Most of the
rest is the wording of messages, or a check that a later one repeats. The scores were not taken again.

## Bad networks

Picture-only interruptions in browser tests cut picture requests while keeping catalogue
and editor requests available, including when a local build shares one origin.

What the app does when a download is cut half-way, crawls at a few KB/s or keeps
dropping (decided 2026-10-25). Every file GladOffice downloads after the shell is
covered: an editor's code, a template, its pictures, a font and the converter.

- **Nothing half-done is kept.** A response cut mid-body is never stored by the service
  worker, in any of its caches; the next use downloads it again. A cut is a network
  failure, not a cache failure: it never shows "Offline caching is unavailable", which
  stays for a cache that is full or cannot be opened. A cut is told by the cache
  write's error: `TypeError`, `NetworkError` or `AbortError`, or Firefox's bare
  network codes (`NS_ERROR_NET_…`, `NS_ERROR_OFFLINE`, `NS_ERROR_ABORT`).
- **The user is told, in the current language.** An editor whose code did not arrive
  shows the failure panel with "The editor could not load. Check your connection and
  try again." and Try again, never the browser's own error text; that text goes only into
  Copy error details (`an editor whose code failed to load shows the connection text and
copies the browser's error`, `apps/web/tests/components/error-report-ui.test.ts`), since
  a chunk or worker that fails to load or run in one browser looks the same; a template that did not
  arrive shows the same panel with its reason. A template that opened without some of
  its pictures says so in the editor ("Pictures that could not be downloaded: {count}.
  Check your connection and open the template again."), and so does one applied from an
  editor's template library; the missing pictures are empty frames
  (or keep their address, from a picture site, and show once the connection is back).
  A font that did not arrive draws in a fallback face, as CSS does, and loads in the
  next document opened once the connection is back. The converter's failure shows the
  failure panel with Try again.
- **A connection failure is not a new release.** A chunk that fails to load reloads the
  page for a new release (architecture.md, A release removes the previous release's lazy
  chunks) only when the host answers: the shell first asks it for a small file past the
  service worker; when that fails too, nothing reloads and no "new version" notice shows,
  so the tab and its failure panel stay.
- **Nothing spins forever.** An opening editor gets the failure panel after 15 s without
  progress (shell.md, Opening). On a connection of a few KB/s its files can wait behind
  the page's own downloads: any file the page finishes downloading also restarts the
  limit, so a slow but working connection shows the moving download bar, not a failure.
  A download that keeps dropping ends in the editor or in the failure panel. The
  converter gives up after 3 minutes without a progress report and shows Cancel
  meanwhile (architecture.md, Heavy files on use). What the page draws by itself, a chart's plot
  in Docs or the preview of a changed style, has no command to repeat: its code is asked for again
  when the browser says it is online or the page is shown again; a hidden page asks nothing, and closing
  the document ends it; meanwhile a chart shows its values (`a chart whose drawing does not load shows
its values`) (`loadUntilThere`,
  `packages/docs-core/src/editor/load-until-there.ts`; `a part that did not arrive is asked for
again once %s`; `a chart opened while the connection is gone gets its plot once it is back`,
  `apps/docs/tests/chart-caption-render.test.ts`). A command whose code loads on use and
  fails to load (offline before it was cached) replaces its "Exporting…" or "Printing…" with
  the failure (`an HTML, EPUB or images export whose code fails to load says it failed`,
  `apps/docs/tests/file-export-load-failure.test.ts`; Sheets' Page Layout, Print and Export
  as PDF, `a Page Layout command, Print or Export as PDF whose code fails to load says why`,
  `apps/sheets/tests/page-layout-load.test.ts`; PDF to Office and OCR,
  `apps/pdf/tests/app/convert-load-failure.test.ts`; 3D's Render image, `Render image whose
code cannot load says so and can be tried again`, `apps/scene3d/tests/render-load-failure.test.ts`).
- **Late results.** What a person chose for one element goes into that element, also when
  another one is selected, or another page shown, before it arrives (a library picture, a photo
  or video for a frame, an icon's weight, a shape's
  picture fill: `packages/artboard/src/components/toolbar/late-picture.test.ts` and
  `picture-fill.test.ts`; Living Photo's Fill, Detect and Freeze subject: `LivingPanel.test.ts`;
  3D's Replace model: `model3d/controls.test.ts`).
  In the design editors every change of elements goes to the page that has them, the page
  shown first (`a picture or a video for a frame goes into it, also when another page is
shown by then`).
  A picture, table, sound or clip that is pasted, dropped or taken from a library there goes to
  the page it was started on, also when that page was moved, and into the frame selected then
  while it is still empty, else it is a new element; when the page is gone it goes to the page
  shown. It is selected only when its page is shown, else the selection stays as it is.
  Files dropped together keep their order
  (`packages/artboard/src/components/canvas/late-insert.test.ts`). Paste in the menu goes to the
  page shown when it was chosen, not when the clipboard is read (`clipboard.test.ts` there), and
  so does Change background image.
  A dialog closed while it works changes nothing when the work ends, says nothing and leaves
  a dialog opened since alone (background music, the equation, Print; Sheets' equation and
  icons: `apps/sheets/tests/late-picture-dialogs.test.ts`).
- **A failed download is tried again.** Code that keeps a downloaded engine or font for the
  session forgets it when the download fails, so the next use asks again, with no reload:
  the PDF font subsetter (`a font is embedded once the network is back, after its first try
failed`, `packages/pdf-text/tests/subset-retry.test.ts`), Music's notation font (`the
notation font is asked for again after its download failed`,
  `apps/music/tests/notation-font-retry.test.ts`), the picture editor's AVIF encoder and
  PDFium (`packages/image-editor/tests/formats-retry.test.ts`).
- **Templates stop after 30 s without bytes.** The template JSON and its translation
  shard have a 30 s quiet limit, including a request that never sends headers. A failed
  translation keeps the original language, as usual. Each non-empty body chunk restarts
  the limit. On expiry the reader is cancelled and the fetch is
  aborted; opening ends in the existing failure panel with Try again. A later open
  starts a fresh request. This also applies to template-panel loads.
- **Export retries failed fonts.** Before Design, Website & App or Slides exports a PDF,
  PNG or JPEG (including Copy image and the workspace export), inspect `document.fonts`
  for failed faces in the document's families and script fallbacks. Re-declare just
  those CSS faces and load them once more; each re-declared `src` URL carries a new
  `#retry-N` fragment, since Firefox keeps the failed face of an identical rule (the
  fragment changes no request). If any still fail, name the families and ask
  the user to check the connection and retry or explicitly export with fallback fonts.
  Cancel leaves the document and export dialog open. The new warning stays English
  until the translation pass. An export through the workspace control (an AI's, or
  Batch convert's; conversions.md 10.3) asks nothing: it exports with the fallback fonts
  and the returned file's `notices` name the families ("Some fonts could not be
  downloaded: {fonts}. Exported with fallback fonts."). Acceptance: `an export through
the workspace control never asks about missing fonts`
  (`packages/artboard/src/mount.test.ts`).
- **Try again recovers.** Once the connection is back, Try again in the failure panel
  opens the editor, the template or the converted file; a reopened document loads its
  fonts.
- **How it is tested.** `e2e/web/bad-networks.spec.ts` plays the host
  (`e2e/web/net-host.ts`): it serves the production build, and the template, picture and
  font sites on the origins the build was made for, and can make chosen files trickle in,
  cut every open response mid-body and refuse connections until the network is back,
  the service worker's requests included, in every engine. The slow and flapping tests
  use Chromium's network emulation (DevTools protocol), with the service worker blocked
  because its own requests are not throttled with the page's; they run in Chromium only.
  Run it against a build with the site variables and the converter, the main site on a
  port of its own (`GLADOFFICE_TEST_NET_PORT`, default the lane's preview port + 40;
  docs/testing/e2e.md, Ports), with `GLADOFFICE_TEST_URL` set and the
  `GLADOFFICE_TEST_*_URL` variables naming the sites' origins.
- Acceptance (`e2e/web/bad-networks.spec.ts`):
  `an editor download cut mid-way keeps no partial file, says it could not open, and Try
again opens it`, `an editor download cut by going offline says to check the
connection, and Try again opens it online`, `a template download cut mid-way says it
could not open, and Try again opens it`, `a font cut mid-download draws in a fallback,
keeps no partial file, and loads once the network is back`, `the converter cut
mid-download says the file could not open, keeps no partial piece, and Try again
converts it`, `a picture cut mid-download leaves an empty frame and says so; the
template opens whole again`, `at a few KB/s the editor download keeps moving past the
15 s limit, then opens`, `a flapping connection ends in the editor or in Try again,
never an endless spinner`. Unit: `a response cut mid-body is not stored and raises no
cache warning` (`apps/web/tests/service-worker-cache.test.ts`), `a failed chunk while
the host cannot be reached neither reloads nor offers a reload`
  (`apps/web/tests/stale-build.test.ts`), `an editor whose code failed to load shows the
connection text` and `a finished page download restarts the 15 s limit`
  (`apps/web/tests/workspace-opening-progress.test.ts`), `reports the pictures it could not inline`
  (`packages/artboard/src/utils/inlineImages.test.ts`). Additional acceptance:
  `a template that sends no headers times out and opens on retry`,
  `a template body that stops sending bytes times out and cancels its reader`,
  `template bytes restart the quiet limit`,
  `export retries only failed faces used by the document`, and
  `failed fonts require a choice before exporting with fallbacks`.
  Browser: `a stalled template ends in Try again and opens when the connection recovers`,
  `export retries a failed font in the same document`, and
  `an export warns about fonts that still fail and Cancel keeps the document open`.
  A `.pptx` before the code after the opening is there: `it opens, presents and saves with a
new picture on a slow line, each waiting for what it needs`, `a save that lost the
connection before its code came says so, keeps the work, and saves it once back`; and in
  `e2e/web/offline.spec.ts` `a .pptx opens, presents and saves with a new picture for the
first time offline` and `a new deck exports to PowerPoint for the first time offline`.

**Markdown and HTML limits** (fixed 2026-10-25). `marked` (under Tiptap's Markdown parser
too) is quadratic on emphasis runs and on deeply nested lists, and Tiptap's own list and
table tokenizers are superlinear: a real 1 MB Markdown file takes about 10 s. So every
Markdown parse the app runs on a page now runs in a Web Worker
(`@gladoffice/markdown-docx/off-thread`, its worker `markup-worker.ts`, over
`@gladoffice/platform/timed-worker`): the Docs import of `.md` and of the Markdown an
`.html` file becomes (Tiptap's parse, returned as JSON), the Code & Text preview, its
diagram scan and Print (`marked`'s tokens, rendered on the page by the same renderers),
and the Docs Markdown paste (tokens, rendered and sanitised on the page). The output is
the one the page parse gave. The limits (`MARKUP_LIMITS`):

- **Size:** a file, paste or preview text larger than 16 MiB is refused before parsing.
- **Time:** a parse still running after 15 s (a paste: 5 s) is stopped by terminating the
  worker; the next parse starts a fresh one. The clock starts once the worker has loaded:
  loading its module, which takes seconds on a busy machine, has its own 60 s allowance,
  so a small file is never refused as too complex because the worker was slow to start.
- **Nesting:** a list item indented 256 columns or more (a list nested about 128 deep;
  `marked`'s memory grows by about 300 MB a second on those) is refused before parsing.
- **HTML:** the Docs import still parses HTML detached on the page (Tiptap's HTML parse
  needs a DOM, and browsers' HTML parsers are linear and cap nesting). It refuses a page
  whose tags, counted in its text, nest more than 4,096 deep (jsdom, which the CLI and
  the tests use, has no nesting cap and stalls), and one with more than 50,000 elements
  before converting it.
- **Raw HTML in Markdown** that the Docs import's own check misses is parsed with a DOM,
  which the worker has not: the worker says so and the import refuses the file as it
  refuses other raw HTML (`unsupported-html`).

Docs shows a refused file on the tab's failure panel ("This file is too large to open
here…", "This file is too complex to open…"), with Report on GitHub; Code & Text shows
the same in place of the preview, where an edit stops the lex of the text before it, so the
next one's time limit is not spent waiting behind it (`an aborted lex is stopped, and its time
is not taken from the next one`); a paste that hits a limit pastes the text as it is.
Without Worker support (tests, old engines) the same parse runs inline, after the same
size and nesting checks. Acceptance: `a Markdown file over the size limit is refused
before parsing`, `a deeply nested list is refused before parsing`, `a parse that runs
past the time limit is stopped and refused`, `an HTML page with too many elements is
refused`, `an HTML page nested too deeply is refused before parsing`, `normal Markdown
parses to the same document off the page`
(`packages/markdown-docx/tests/off-thread.test.ts`, `apps/docs/tests/markup-limits.test.ts`);
`a timed worker answers, times out, restarts and falls back inline`, `the time limit
starts when the worker has loaded` (`packages/platform/tests/timed-worker.test.ts`). The
same timed worker carries long work too (2026-11-24): a call may move buffers instead of
copying them (a transfer list on the request and on the answer), report progress, be
cancelled by an `AbortSignal` (the worker is terminated and the calls queued behind it go
to a fresh one, unless they moved buffers into the old one) and run with no time limit
(only the 60 s load allowance applies). Acceptance: `a timed worker transfers buffers both
ways`, `a timed worker reports progress`, `an aborted call stops the worker and the other
calls go on`, `a call with no time limit is never stopped` (same file); `a paste over the limits stays literal
text`, `the preview of normal Markdown is the same from worker tokens`
(`apps/code/tests/preview.test.ts`, `apps/docs/tests/markdown-paste.test.ts`); `a Markdown
preview past the time limit says so and the window keeps responding`, `a Markdown file
past the time limit fails its Docs open with Report on GitHub`
(`e2e/web/markup-limits.spec.ts`, Chromium).

**XML part limit** (fixed 2026-10-25). zip-gate (upstream code) allows 256 MiB a part,
enough for a 200 MB XML part to exhaust a parser. GladOffice's own entry points refuse a
zip whose XML part (`.xml`, `.rels`, `.vml`, `.musicxml`) declares more than 64 MiB
inflated, before any engine reads it: the Docs mount (`validateDocsFamily`), the Slides
import (`importPptx` in `@gladoffice/pptx-artboard`) and the MusicXML `.mxl` reader
(`@gladoffice/music-core`). Media parts keep zip-gate's limits. The check reads the
central directory only (`assertXmlPartsWithinLimit`, `@gladoffice/platform/zip-parts`)
through zip-gate's own reader, so a ZIP64 file is held to the same limit (2026-12-24);
a part that declares less than it inflates to is still caught by zip-gate's metered
inflate, which every engine runs before parsing. Each editor names the limit in the UI
language. Acceptance: `an XML part over 64 MiB is refused before the engines`, `an XML part
over 64 MiB is refused in a ZIP64 file too`, `media
parts keep the engines' limits` (`packages/platform/tests/zip-parts.test.ts`); `a pptx
with an oversized XML part is refused before import`
(`packages/pptx-artboard/tests/xml-part-limit.test.ts`); `an mxl with an oversized XML part
is refused` (`packages/music-core/tests/mxl-part-limit.test.ts`). The `.mxl` reader loads
both checks (zip-gate and the XML part limit) with the first `.mxl`, not with the Music
editor's first open; a failed load refuses the file, it never opens it unchecked: `a failed
load refuses the .mxl; a plain MusicXML file opens without them`
(`packages/music-core/tests/mxl-zip-checks-on-use.test.ts`).

## Narrow screens

Owner decision, 2026-11-01. Widths are CSS pixels of the viewport.

| Width         | Requirement                                                                                                                                                                                                                                                                     |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 320 px and up | Required everywhere: every page and editor is usable, with no sideways scrolling of the page, no clipped or overlapping controls, and every action reachable. Labels may shorten (with a `title` or `aria-label` that reads them in full). This is WCAG 2.1 SC 1.4.10 (Reflow). |
| 360–430 px    | The phone design target: layouts are designed and polished here (most phones). Screenshots and E2E phone runs use 390 px.                                                                                                                                                       |
| 280–319 px    | Best effort: site pages (Home, the template library, the style site, the About, Privacy and Licences pages) have no sideways scrolling and stay readable and tappable (older folding phones' cover screens, split screen). Editors only have to open and not break.             |
| below 280 px  | Not supported.                                                                                                                                                                                                                                                                  |

- Resting the pointer on text cut with an ellipsis shows the full text in a native
  tooltip. This covers Sheets function descriptions in Insert Function and suggestions,
  music library and picker names, the phone list's style, length and tempo, Audio sound
  names, Animate motion names, PDF tabs and bookmarks, and the template card's whole
  category, pages and author line. Controls keep their own action or description tooltips.
- Layouts are fluid (no fixed minimum widths above the viewport); content that is wide by
  nature (a sheet grid, a slide canvas, a code line) scrolls inside its own frame, never the
  page. Translated labels have room beside fields and shortcuts. Menus grow to fit
  their rows up to the window limit, and buttons grow taller when their labels wrap.
- Phone screenshots for UI work include 320 px; site-page work also checks 280 px.
- `hscroll` findings of the language layout matrix are checked at 320 px as well.
- The matrix includes `phone320` (320 × 640, touch, alongside the existing 390 px
  `phone`) by default; `--viewports` can select it on its own.
- Home headings and actions wrap within their column. The template library's search
  can shrink within the dialog, including at 280 px. Filter controls and preview
  toolbars wrap to keep their actions reachable; deliberately wide preview content
  and category strips keep their own scrolling frames. Static site pages already use
  fluid widths and wrap long text, including licence links and connector commands.
- An editor's top bar fits 320 px: on a phone the right-hand cluster of the design
  editor (Slides, Design, Web) shrinks and slides inside its own row instead of pushing
  the page sideways, and the present menu's Presenter view (a second window) is left out
  below 640 px.
  Acceptance (`e2e/web/narrow.spec.ts`): `<editor> fits a 320 px phone and its File menu
opens inside the window`, for every editor.
- Acceptance (`e2e/web/narrow-site-pages.spec.ts`): `Home and the template library have
no sideways scrolling at 320 px`, `Home and the template library have no sideways
scrolling at 280 px`, `site pages have no sideways scrolling at 320 px`, `site pages
have no sideways scrolling at 280 px`. Style-site acceptance
  (`e2e/styles-site/styles-site.spec.ts`): `pages have no sideways scrolling at 320 px`,
  `pages have no sideways scrolling at 280 px`. Run these with the final all-browser
  E2E block; feature work uses static layout inspection, unit tests and typechecks only.

### Website template QA scan

Owner decision, 2026-11-01 (TODO.md, Website template QA scan). `packages/templates/tools/website-qa.mjs`
exports each website or mobile-app template with the editor's web exporter (the render
harness's `__exportHtml`, both colour schemes as the Export dialog passes them: the
template's own `colorScheme` with its written colour map, else stylepick's `schemeOf`) and
opens every page in headless Chromium:

- **320 px** against 1280 and 390 px: sideways scrolling; texts, pictures and links shown at
  1280 px and missing at 320 px (not drawn, zero size, off screen, clipped, more than half
  covered), `lost-at-320` when they still show at 390 px, `lost-deliberate` (listed, not
  counted) when the template hides them at phone width or moves them into a menu or an
  accordion; text clipped by a box (its glyphs' ink, from the font's measured ascent and
  descent, past the box by more than 3 px, so a display numeral whose line box is taller
  than its box is not clipped); text over text or over a picture where it was not at
  1280 px; text under 12 px; tap targets under 44 px (`aa: false` also under 24 px; links
  inside a line of text are exempt). A swipe row's cards count as shown. Fixed and sticky
  boxes (a bottom tab bar) move with the window: an element inside one is checked for cover
  where it is drawn at the opening scroll, without scrolling, and is never compared with a
  page element for overlap (owner decision, 2026-11-03; scan 3's false positives).
- **Hover and focus** of every link and button (1280 px light and dark, 390 px light; focus
  at 1280 px light): a screenshot of the target and its texts at rest and in the state, each
  with and without the texts (`color: transparent`); the difference is the text's ink.
  `hover-hides-text` when the ink drops below 40 %, `hover-covers-text` when
  `elementsFromPoint` names what is drawn over the letters, `hover-low-contrast` when the
  state's contrast fails and is worse than at rest, `hover-stacked` when the hovered box newly
  runs into another text or four kinds of effect change at once.
- **Light and dark** (`prefers-color-scheme`) at 1280 and 390 px: every text's contrast with
  the mean colour drawn behind its letters (full-page shots with and without text, so
  textures and pictures count, as the critic's `tileColour` does); `low-contrast` under 4.5:1
  (3:1 for large text), `same-colour` under 1.5:1; `dark-unchanged` when the dark scheme
  leaves the page as it is. A text under a fixed or sticky box in the full-page shot (the
  tab bar over the first screen's button) is measured on shots with those boxes hidden: the
  page scrolls it out from under them.

- **Structure** (1280 px light; owner decision, 2026-11-02; docs/spec/editors.md, Semantic
  boxes and links): `svg-simple-shape` (an element's SVG that draws only a rectangle, a
  rounded rectangle, a circle or ellipse, or one straight line, solid: CSS draws it);
  `link-smaller-than-button` (a link whose box is under 60 % of the button drawn around it:
  its parent element painted as a button, or a sibling shape covering that parent; a parent
  holding other links, a tab bar or a header, or as wide as the page is no button);
  `hover-off-link` (a hover effect of the page's timeline that listens on an element outside
  every link while that element holds a link or half its box is a link's, or that moves
  something outside the link it listens on; a row or card moved as a whole by its one link,
  and a part of a frame with one destination whose hover the export moved onto that link,
  pass, owner decision 2026-11-03; a press, `tap-press`, may press the box that holds its link); `nested-interactive` (a link, button or
  `[role=link]`/`[tabindex]` element inside another); `link-without-hover` (a link, a run link
  inside a text included, whose own and descendants' computed style, pseudo-elements, the parts its hover moves and the
  elements a hover listening on it plays on (a card or row around it, QA scan 4) are the same
  with the pointer on it as at rest); `button-label-off-centre` (a painted link or button up
  to 160 px tall with one text whose glyphs' centre is more than 3 px from the button's,
  down, or across when the text is centred); `button-without-link` (a `<button>` the export
  wrote for a button with no link: listed, not counted); `card-partly-linked` (a frame of a
  card's size with a picture and texts whose links all lead to one place, and that place
  answers on less than 60 % of the card: sampled on a 10 × 10 grid; button links do not
  count, so a section whose only link is its call to action is no card, and a frame holding
  several cards, each with its picture and link, is a collection, its cards judged one by one).
- **Idle motion** (1280 px light, full motion; owner decision, 2026-11-02): the page is
  scrolled through and back, entrances get up to 8 s to run out, then every element's box,
  transform and opacity are sampled six times over 3 s; `idle-motion` lists what still moves
  with no running bounded animation of its own (a single long pass, a 14 s Ken Burns, is
  not listed) and what runs without end; `picture-box-moves` lists a picture whose own box
  changes while it plays (its zoom must move the picture inside its frame, motion/effects.md 2.4).
  `parallax-static` (owner, 2026-11-03) lists an element the page's timeline gives a
  `scroll-parallax` whose picture (the part that pans in its frame, else the element) moves
  under 5 px per 100 px of scroll against the page: brought to 60 % of the viewport, left
  to finish its entrance, then scrolled 400 px. Acceptance: `finds a declared scroll
parallax that does not move over a 400 px scroll (parallax-static)`.
- **Right to left** (1280 and 390 px; owner, 2026-11-02): on a page laid out right to left,
  `rtl-edge` lists a text narrower than 90 % of the window whose letters touch one of its
  sides (within 2 px) while at least 16 px stays on the other (`side`: `start`, the right, or
  `end`): a padding or margin left on the side a left-to-right page has it
  (auto-layout.md, Right-to-left pages mirror every inline-direction spacing). Acceptance:
  `finds a text flush to a side of a right-to-left page (rtl-edge)`.
- **Menu** (owner findings, 2026-11-03; auto-layout.md, Nav): at 390 and 320 px in light
  and dark, each drawn collapsed-nav menu button is clicked and its open panel measured.
  `menu-off-screen` when the panel or a link runs past a side of the window (`side`), or a
  link's middle cannot be tapped (`unreachable`: clipped or covered), or the button itself
  cannot be clicked (`why`: `button off screen`, `button cannot be clicked`); `menu-low-contrast` with
  the worst link under 4.5:1 on the ground under it. A finding both schemes share is listed
  once. Acceptance: `finds a menu panel past the window and links in the panel's own colour,
in both schemes`, `passes a readable menu inside the window`.
- **Spacing** (1440 px light; owner, 2026-11-03): per top-level section, its texts, pictures
  (not one as large as the section: its ground), links and buttons are swept top to bottom;
  a stretch no block covers across the section is a gap. `gap-too-large` when a gap before a
  heading (a text at least 1.25 × the section's median text size) exceeds 14 × that size and
  240 px, or any other gap 7 × and 130 px. Calibrated on 20 random website templates and on
  website-jeonju-evening-verse-site-g6065 (its heading-to-cards and checklist gaps, 16.8 ×
  and 7.7 × an 18 px body, must be found). Acceptance: `finds a gap far larger than the type
around it, and leaves a designed break before a heading`.
- `--only static,hover,structure,idle,menu,gap` runs only those groups (a quick pass).
- **Fade to the page** (structure): `fade-reveals-page` lists a picture that covers its
  section (a frame nearly as wide as the window), fades with the scroll and has nothing
  painted behind it, in the section or up to the page.

Pages are settled first: scrolled through so entrances start, finite animations run out (then
jump to their end) and loops pause; the static passes emulate reduced motion. A finding
repeated on several pages is listed once with its `pages`.

```bash
(cd packages/artboard && bunx vite --config dev/vite.config.ts --port 4600 --strictPort --host 127.0.0.1 &)
cd packages/templates
GLADOFFICE_RENDER_URL=http://127.0.0.1:4600/ nice -n 10 node tools/website-qa.mjs <id…> \
  [--ids file] [--workers 3] [--no-hover] --out <dir>
```

The output is `<dir>/report.json` (per template its findings with page, width, scheme,
element id, kind and measured values, and the seconds it took), `<dir>/contact.html` (a card
per finding with cropped screenshots, at rest and in the state for hovers) and the exported
pages under `<dir>/<id>/site/`. Tests: `src/website-qa.test.ts`.

## Language layout matrix

A release check (Release process, step 1): every interface language on a desktop
(1280×800) and phones (390×844 and 320×640), in Chromium, against a running build:

```bash
node tools/i18n-matrix.mjs --url http://127.0.0.1:4174 --out ../i18n-matrix-<date> \
  [--langs en,ar] [--viewports desktop,phone,phone320] [--screens home,docs] [--jobs 3]
```

- **Screens.** Home, the command palette, About, AI settings, the About page, the shared
  File menu, and each editor (Docs, Sheets, Slides, PDF, Design, Website, Code & Text,
  Music) with its toolbar or ribbon, plus one main dialog each, opened by keyboard or a
  stable hook, never by a translated name: Docs Find and Replace (Ctrl+H), Sheets Format
  Cells (Ctrl+1), the artboard's keyboard shortcuts (`?`) in Slides, Design and Website,
  PDF QuickSign, the Code & Text search panel, Music Transpose. A dialog shot inspects the
  dialog only.
- **Findings.** `clipped` (text cut by its box or a clipping parent), `spills` (text
  running out of a control that does not clip), `ellipsis` (shortened with no title or
  aria-label that reads it all), `overlap` (two controls drawn over each other; a control
  set inside another one and content scrolling under fixed chrome do not count),
  `offscreen` (a control outside the window with no scrolling parent), `hscroll` (the page
  or an editor frame scrolls sideways), `untranslated` (English in a non-English
  interface, with the dictionary keys behind it when known: not translated in the
  dictionary, shown in English although translated, or hard-coded), `script` (text in a
  script the language does not use; native language names excepted), `direction` (`dir`
  or the mirrored File menu wrong for the language). Document content, template names and
  authors, fonts, key caps, brand names, file extensions and the values
  `tools/i18n-same-as-english.json` accepts are not interface text. English runs first and
  is the reference for hard-coded strings.
- **Report.** `report.json` (per screen; a translation list per language and key, with
  `untranslated`, `too long` and `wrong script` rows) and `index.html` (a contact sheet
  of the screenshots grouped by language). Layout findings are fixed in the components;
  translation rows go to the translators (AGENTS.md, Who does what). A site page with no
  version in a language (the About page) is the English page by design and is not
  checked for English.

### Layout regression acceptance

`e2e/web/i18n-layout.spec.ts` covers the matrix's component fixes:

- `artboard shortcuts wrap translated labels and key caps without horizontal scrolling`:
  open `?` in Slides, Design and Website in Russian on desktop and phone; labels and
  key caps wrap within each row, and the dialog has no horizontal overflow.
- `Docs style cards expose their full translated names on hover`: the ribbon keeps
  its compact ellipsised labels and gives every card a native `title` with its full
  name, including after a live language switch.
- `Music lowest-note labels expose their full translated names on hover`: the track
  panel's lowest-note label has a native `title` with its full name, including after
  a live language switch.

## CI (`.github/workflows`)

Owner decision, 2026-11-12: E2E runs mainly on GitHub CI, sharded; the local machine keeps
focused runs during development. Since 2026-11-22 (owner decision, replacing the nightly full
tier of 2026-11-17) CI has the push tier, three release suites started by hand and the
release gate; no test runs on a schedule (the weekly advisory scan, owner decision
2026-12-11, only reports). [`docs/testing/ci.md`](../testing/ci.md) holds the
jobs, triggers, timings, caches and the commands that run each tier locally;
[`docs/RELEASE.md`](../RELEASE.md) is the owner's release runbook.

- **Push tier** (every push to `main` and every pull request; the merge gate, about 25
  minutes): `ci.yml` (formatting, licences, every `check:*` guard, lint, `typecheck:all`,
  committed fixtures, dead code; `test:all` in four shards and the sheets compatibility
  gate) and `web.yml`
  (one sparse build and `check-web-build`, then the `push` set of `e2e/web/ci-specs.ts` on
  Chromium in sixteen shards and one merged report). The push set leaves out the specs that
  need the template pictures, another server or local baselines, and the slow ones (`SLOW`:
  a file over a minute on its own). Both push and release suites leave out
  `measure large saves, folder reopen and PDF printing` (`big-files-measure.spec.ts`).
  Its wall times and longest main-thread tasks are reported without a timing gate.
- **Release suites**, one reusable workflow (`release-suite.yml`, input `level`), each started
  by hand only (`workflow_dispatch`), early, before a release:
  - **full** (`full.yml`): the `full` set on Chromium, Firefox and WebKit on Linux and macOS
    and on Chromium and Firefox on Windows (Safari does not exist there; decision
    2026-12-30), and the load-sensitive specs alone on each; the site modes (img0-img2 among
    them), the render harness, the visual diff, the UI sweep, the complete Lighthouse
    release check (Home and every editor's first open, mobile and desktop, four categories
    at 95 or more, the median of three runs), the complete axe-core scan
    (`bun run check:a11y`), the style and Help sites with Lighthouse on their pages; on
    macOS and Windows the build and the web unit tests. Before every formal release.
  - **lite** (`release-lite.yml`): Linux on three browsers with the load-sensitive specs,
    WebKit on macOS, Chromium on Windows, the site modes, the render harness, the visual
    diff, the sites and os-build; no UI sweep, app Lighthouse or
    axe-core scan. Enough for a patch or a tester build.
  - **sites** (`release-sites.yml`): the style and Help sites and the docs alone, their E2E on three
    browsers and Lighthouse on their pages, after site-only changes.

  A failure opens one issue per level (label `release-suite-<level>`) or comments on it, with
  the failed tests by name.

  macOS never holds up a release (decision 2026-12-22): full and lite start their macOS jobs
  as a run of their own (`release-macos.yml`, levels `macos-full` and `macos-lite`) on the same
  build and do not wait for it, and the release gate never asks for it. Linux and Windows
  block. A macOS failure, or a Mac GitHub did not give, is in that run's own issue and becomes
  a `TODO.md` line.

- **Desktop suite** (`desktop-suite.yml`, by hand only, input `systems`): the desktop
  packages and tests of each system asked for, apart from the release suites, so a desktop
  failure never holds up a web release (the owner's release order, 2026-12-14). A desktop
  release needs a green run on its commit that built every system it publishes.

- **Release gate** (`release-gate.yml`, `tools/ci/release-gate.mjs`; also the first step of
  `bun run deploy` and `deploy:app`): a commit is tagged, released or deployed only when the
  push tier passed on it and a recorded green release suite covers it: full for a formal
  release (`vX.Y.0`, `vX.Y.0-beta.N`, or no version tag), full or lite for an Alpha
  (`vX.Y.0-alpha.N`; owner decision, 2026-12-18), a patch or a tester build, on the commit
  or on an ancestor with no product change since
  (`tools/ci/release-gate.config.json`), plus a green sites run when only site files changed.
  It starts and reruns nothing; the owner's emergency skip is an input of the release
  (`RELEASE_GATE_OWNER_SKIP=1`: the desktop release's dispatch input `skip-release-suite`, or
  set for a local deploy), never text in a commit, with a warning and a note in the release. `desktop-release.yml` then builds
  once and smoke-tests the output.
- `retries` is 1 on CI (`CI` set) and 0 locally, so a test that passes on its retry shows as
  flaky in the report. Actions are pinned by full commit SHA with a version comment.
- Acceptance: `a push run leaves out the picture, server, baseline and slow specs, the full
run the server, baseline and load-sensitive specs`, `the UI-consistency spec stays in the push set`,
  `the push workflow runs set push on Chromium in as many shards as its matrix lists`,
  `no test runs on a schedule: the release suites are started by hand and share one
reusable workflow`,
  `the full suite runs set full in its shards and every server spec in the harness job`,
  `the full set leaves out the load-sensitive specs, and a serial job runs each alone after
the shards`,
  `the lite suite runs Linux on three browsers, WebKit on macOS and Chromium on Windows, and
the load-sensitive specs on Linux only`,
  `no suite runs WebKit on Windows, where Safari does not exist`,
  `only the full suite runs the UI sweep, the app Lighthouse and the axe-core scan; the sites
run in every level, and the sites level runs nothing else`,
  `the full suite holds Lighthouse to 95 on every page in four categories over three runs,
and runs the axe-core scan when the commit has it`,
  `a failed release suite opens or updates one issue per level, and only that job may write
issues`,
  `macOS never holds up a release: its jobs run in a run of their own, which the suite starts
and does not wait for`,
  `no work runs twice across the push tier, and nothing slow is left in it`
  (`tools/tests/e2e-ci-specs.test.mjs`), `a release passes the release gate first and is
smoke-tested before it is attached` (`apps/desktop/scripts/release-workflow.test.mjs`),
  `a formal release refuses a lite record; a patch takes it`,
  `an Alpha takes a lite record; a Beta and a minor release still need full`,
  `a green record on an ancestor covers the commit when only documentation changed since`,
  `a product change since the newest record needs a new run`,
  `site-only changes since the full record are covered by a later green sites record`,
  `the skip keyword passes without a record, loudly, but not without the push tier`,
  `a macOS run that failed, still runs or never started leaves the gate open, and the gate
never asks for one`
  (`tools/ci/tests/release-gate.test.mjs`), `the deploy script runs the release gate and the
check before wrangler` (`tools/tests/check-deploy.test.mjs`), `each score is the median of
the runs, and a median under 95 fails the check` (`tools/tests/lighthouse-pages.test.mjs`), `the shards run every command of test:all once, and
nothing else` (`tools/ci/tests/test-shard.test.mjs`), `only the per-push E2E build builds sparse`
  (`tools/tests/check-web-build.test.mjs`), `fetches one group alone, and a tidied cache
keeps only its packs` (`tools/tests/packs.test.mjs`).
- **Status:** these jobs could not run before the repository's first push (2026-12-19);
  their first runs are checked from then on (`TODO.md`, "After the first push"). The
  workflows pass `actionlint` 1.7.7 with ShellCheck 0.10.0 (2026-11-22).

## Budgets

- Initial shell JavaScript: at most 150 KB Brotli. It was 65.6 KiB on 2026-10-15. Record the
  new baseline in `TODO.md` whenever it moves by more than 5 KB.
- The shell warms its dialogs after paint or loads them on the first question. The tab
  menu, playback control and editor choice strip load with their use. All stay in the
  offline precache. Acceptance (`tools/tests/check-web-build.test.mjs`):
  `shell dialogs and document tab controls stay out of the initial shell`.
- The shell's first JavaScript also leaves out (2026-12-31, `apps/web/tests/shell-first-load.test.ts`:
  `holds saving and the notices, and no part that loads later`):
  - the English only late parts say (`apps/web/src/i18n/en-late.ts`: Batch convert, Install,
    Settings, Inspect document, the libraries). A module that names one of its keys imports it, so
    the words are there before the part can show them, and it is in the offline precache. The
    header, Home, saving (Save As, version history and Git folders too), recovery, the linked
    tabs, every notice and the strips over an opened file keep their words in `en.ts`: a save
    never waits for a file of words (`a part that says late English imports it, and no first part says any`, `saving,
its questions and the notices need no late English`).
  - the table of the package folders' codecs (`apps/web/src/package-formats.ts`), in one chunk
    with the palette and the shell's questions, which loads right after the first paint. The
    kinds it knows stay in the first load (`late-package-formats.ts`), so a folder that needs no
    codec opens and saves also when that chunk cannot load (`the first load knows every folder
kind that has a codec`).
  - what opens the document a new link or a deep link names (`apps/web/src/lib/open-link.ts`):
    only a visitor who arrives by one needs it. Home's New buttons and File › New stay.
  - the desktop app's `fetch` and bridge channel (`packages/platform/src/desktop-network.ts`),
    which only an app, with its files on disk, asks for.
- No editor, engine, WASM or font request before first contentful paint on Home. The files
  its HTML names (Inter's Latin slice among them) and the shared interface code are Home's own.
- **Reproducible builds** (2026-11-27). A build does not depend on the folder it is made in:
  the same commit built in two checkouts gives the same files byte for byte, so a budget does
  not move between worktrees. Svelte hashes a component's absolute path into its scoped class
  names (`svelte-1abc2d`) and into the marker of a `<svelte:head>` block, which moved the shell
  by a few hundred bytes Brotli between worktrees; `apps/web/svelte.config.js` (`cssHash`) and
  `apps/web/config/svelte-head-hash.ts` use the path inside the repository instead, and
  `gladoffice-build.json` lists its worker graphs in key order (the worker builds finish in any
  order). Anything else that varies between two builds of one commit is a bug. `node tools/compare-builds.mjs <dist>
<dist>` lists the files in which two builds differ. Acceptance
  (`tools/tests/reproducible-build.test.mjs`): `a component's class name is the same in two
checkouts`, `a class name follows the path inside the repository`, `two builds are compared
file by file`; (`apps/web/tests/svelte-head-hash.test.ts`): `is the same for a component in
two checkouts and follows the component's path`, `is what Svelte writes when it is given the
path inside the repository`.
- **First-open time** (owner decision, 2026-11-21; it replaces the request budgets of
  2026-11-10). Each editor's first open has a budget of modelled milliseconds on a
  reference profile, the first open of an uncached browser tab. The desktop app and the
  installed app read their files from disk or the service worker and pay no network cost;
  the model does not cover them. `tools/check-web-build/first-open-time.mjs` computes, for
  `editor-preload.json` → `opening` (the editor's own files after the shell and the editor
  bootstrap):

  `time ≈ depth × RTT + transfer ÷ bandwidth + js × parse cost`

  - **depth**: the network round-trip levels until the editor can start. The shell first
    reads its kind's opening list, `editor-opening/<kind>.json` (level 1; `getOpeningList` in
    `apps/web/src/prefetch.ts`; architecture.md, Build and hosting), then
    fetches the whole opening list at once (`downloadEditor`, level 2) and starts the editor
    when every file is in (`tab.downloaded`), so its own `import()` calls read the HTTP cache.
    The editor frame (`editor.html`, its bootstrap and the `modulepreload` links Vite emits
    for it; no import map) loads in parallel with these two levels. The levels come from
    Vite's manifest (`dist/.vite/manifest.json`): a static import missing from the batch is
    fetched when its importer is imported, one level later, together with its own static
    imports (Vite's preload list); an `import()` of a file of the opening fetches it one level
    after the last of its importer's static imports, since the importer must run first. An
    `import()` of a file outside the opening is a part loaded on use and off the path. Every
    editor of the 2026-11-21 builds has depth 2: the batch download makes the number of files
    cost bytes, not round trips.
  - **transfer**: the Brotli bytes (`gladoffice-build.json` → `sizes`) of every file on the
    path, the kind's opening list included (`the time model takes the hash-normalised Brotli
sizes of the build report`; the whole `editor-preload.json` is not on the path). Files of one level share the bandwidth, so the total
    counts, not the largest. A worker script the editor starts only on use is not on the
    path (`workersOnUse`, shell.md, Idle preload of the main editors).
  - **js**: the uncompressed JavaScript on the path (the build report's `raw` sizes), for the
    parse and compile cost on a mid-range phone. CSS and WebAssembly count as bytes only
    (WebAssembly compiles while it streams).
  - **The reference profile** (`REFERENCE_PROFILE`, in one place): RTT 150 ms and
    1,638.4 kbit/s (204,800 B/s) down, Lighthouse's mobile "Slow 4G" preset
    (github.com/GoogleChrome/lighthouse, `docs/throttling.md`), and 1 ms per 10 KB
    (10,000 B) of JavaScript to parse and compile (the owner's reference; V8 streams and
    compiles scripts off the main thread, v8.dev/blog/cost-of-javascript-2019). HTTP/2 or 3
    is assumed (Cloudflare): the requests of one level share one round trip.

  The budgets (`firstOpenMs` of each kind in `apps/web/src/shell-registry.ts`, read as
  `FIRST_OPEN_MS`) are each editor's value on the batch36 build plus 3 %, rounded down to
  10 ms (2026-11-21; the owner build `b36-owner2`, PDF from candidate `dda59f0f7f`, which
  holds the PDF editor's own dictionaries merged after it): Docs 5,570, Sheets 15,420,
  Slides and Design 8,440, PDF 11,270, Code 1,650, Music 2,390, Image 860, SVG 1,270,
  Audio 860, Hex 650, Calendar 680, Font 670, Archive and Notebook 660, Email 650, and
  E-book, Video, 3D model, DjVu & XPS and CAD drawing 630. The 3D editor has none yet (it is
  off in every Alpha build): the first build with it on fails until its measured value plus
  3 % is set. The bundle regroup (owner, 2026-11-28) re-set them lower-only by the same rule
  from its build, where that lowered them: Docs 5,560 (measured 5,401 ms), Slides and Design
  6,970 (6,771 ms), Audio 810 (796 ms); every other kind kept its budget, as its measured value
  plus 3 % would have raised it. Image 867 (coordinator, 2026-12-07): the owner-mandated shared
  Select (LazySelect, 2.6 KB) for the Layers blend mode, which is on the open screen. Sheets
  15,520 (measured 15,516, 2026-12-23): `zip` 9.10, which fixes three advisories, makes the
  engine 25 KB Brotli larger (its writer inlines the zopfli encoder calamine turns on). Since
  2026-12-25 the engine leaves out what it never runs: zopfli (`packages/xlsx-wasm/rust/no-zopfli`
  stands in for it), regex's Unicode tables and fallback engines
  (`packages/xlsx-wasm/vendor/README.md`), and the second copy of the ZIP writer
  (`File::buffer` in `xlsx-engine/src/glad/memory_files.rs`); and it is built at `opt-level` 2,
  not 3. Together 113 KiB Brotli, about 560 ms. Regex built for size was refused: wildcard
  formulas recalculated 39 % slower. Re-set lower-only by the same rule from GitHub's build
  of 2670c02a0e (2026-12-30): Sheets 15,360 (measured 14,918 ms), Slides and Design 5,690
  (5,528), PDF 11,160 (10,842), Music 2,370 (2,306), Calendar 670, Font 650, Email, Archive and
  Notebook 630, Hex 620, and E-book, Video, 3D model, DjVu & XPS and CAD drawing 600; the
  others kept theirs. Raised on 2027-01-01, measured + 3 ms: Subtitles 761 (758) and Calendar 677
  (674), as the runtime of Svelte 5.64 is 1,000 B Brotli larger than that of 5.61 (31,890 B for
  30,890), about 5 ms in every editor; the growth is in parts every component needs (attributes,
  proxies, form resets), with nothing to leave out. A change that pushes an editor over its time budget is trimmed, merged or
  deferred, never budgeted in. The byte caps stay as a second guard: Docs' and Sheets'
  first-open Brotli (below), Slides' first-open CSS, the image editor's first open
  (image-editor.md, Budgets) and each viewer's own code (viewers.md, Budgets). The number of
  files is still printed for each editor (`node tools/check-web-build.mjs`: depth, files,
  Brotli, JavaScript and modelled ms) but fails nothing. Acceptance
  (`tools/tests/check-web-build-time.test.mjs`): `the files of the shell download share one
level after the preload list`, `parallel chunks share a level: static imports load
together with their importer`, `a late dynamic import adds one level`, `the model: round
trips, the bytes on the wire and the JavaScript to parse`, `each editor first open stays
within its time budget`.

  Fewer files still help (each one is a cache entry, and many small files compress worse
  than one), and the means below were taken for the request budgets of 2026-11-10. Measured
  then on a blank document from its deep link, Chromium, cold profile, local preview, with
  Save-Data, until two seconds after the editor is ready (`requests`: every request of the
  page and its service worker, HTTP cache and worker answers included; `files`: distinct
  downloads; Brotli of those files, WASM uncompressed as the preview serves it). Before:
  `next` with the WOFF2 faces and no editor before the first open; after: that change on
  top. The opened editor's likely parts (shell.md) load within those two seconds and count:

  | Save-Data | Before: requests / files / KiB | After: requests / files / KiB |
  | --------- | ------------------------------ | ----------------------------- |
  | Docs      | 644 / 197 / 2,849              | 299 / 132 / 2,437             |
  | Sheets    | 344 / 137 / 4,106              | 311 / 130 / 4,102             |
  | Slides    | 583 / 169 / 1,971              | 547 / 161 / 1,965             |
  | PDF       | 291 / 108 / 2,700              | 271 / 102 / 2,695             |

  Unmetered, the same files (no other editor is fetched before its first open): before
  Docs 644 / 197, Sheets 344 / 137, Slides 583 / 169, PDF 288 / 108; after Docs 385 / 132,
  Sheets 311 / 130, Slides 547 / 161, PDF 270 / 102 (requests vary with what loads while
  idle). The opening lists went from Docs 133, Sheets 41, Slides 135, PDF 44, Code 21,
  Music 28 files (1,753 KiB Brotli for Docs) to 68, 33, 127, 41, 20 and 24 (1,145 KiB).
  The means:
  - Svelte's client runtime (`svelte/src/internal/client/`; not the mode flags in
    `internal/flags/`, which switch a mode on when imported) is one chunk
    (`output.manualChunks`, `apps/web/config/shared-library-chunk.ts`), not a dozen tiny ones per editor;
    the shell's language helpers (`@gladoffice/i18n`'s index), Vite's preload helper and
    the shared `scrollIntoViewGently` and `yieldToMain` helpers (Web platform, below; on
    their own one more request for Docs, PDF and Music, 2026-11-12) and the Trusted Types
    policy (`@gladoffice/platform/trusted-types`; on its own one more request for the shell
    and eight first opens, 2026-11-12; no change to the shell's initial bytes, which already
    loaded it) and the menu placement (`@gladoffice/ui`'s `menu-position.ts`, Menus stay in
    the window, shell.md; on its own one more request for the shell and every first open
    with a right-click menu, Slides, Design and Music over budget, 2026-11-14) join it
    (`apps/web/config/shared-helpers.ts`; acceptance: `the Trusted Types
policy joins the svelte chunk with the other shared helpers, and none of them imports
anything`), since the
    shell and every first open load them all; so does Svelte's `MediaQuery`
    (`svelte/reactivity`'s `media-query.js` and `reactive-value.js`), which the artboard
    and the SVG editor both use (on its own one more request for Design and Slides,
    2026-11-12). Only the modules named
    there go into these chunks (`output.onlyExplicitManualChunks`): a named chunk otherwise
    takes in everything its modules import. The File menu, the quick-access group with its
    icons (`lucide`'s Save, Undo 2 and Redo 2) and the icon component they draw with are one
    chunk (`FileMenu`): every editor's opening loads all of them, and once the viewers used
    the File menu alone they became three (2026-11-12). Docs' and Code & Text's off-thread
    helpers stay one chunk with the diagram languages (`off-thread`), which the Markdown
    converters they and the e-book viewer load on use share. The artboard's export fonts
    (`fonts/embed.ts`, `@gladoffice/artboard/export-fonts`) and the list markers they read
    (`text/list.ts`) are one chunk (`export-fonts`): Design's and Slides' first open loads
    them, and the SVG editor's SVG export loads them from outside the artboard, so on
    their own they were two chunks split off the artboard's (2026-11-12).
  - Each package draws with its own copy of the `lucide` icons it imports (the build's
    `ownLucideIcons`, `?lucide-for=<package>`): an icon shared between two packages became
    a chunk of a few dozen bytes, one more request in every first open that needs it, each
    time another editor or viewer started using it (Audio and the video and 3D viewers took
    Slides and Design from 126 to 138 files and PDF from 41 to 48 on 2026-11-12). The copy
    holds only the icons that package's sources import by name: a whole barrel per package was
    1,869 modules the build parsed for nothing, 22,500 across the 12 packages
    (docs/spec/architecture.md, Build memory). The
    Background music dialog's vendored Upload (`packages/artboard/src/vendor/lucide/`) and
    the image editor's vendored icons did this by hand;
    Tried and rejected: Rollup's global merge of small chunks
    (`output.experimentalMinChunkSize`, 20 KiB) moved 185 KB Brotli of lazy code (music
    library data, Sheets helpers) into the shell's initial JavaScript; one chunk for the
    `lucide` icons is 75 KB Brotli, because one dialog uses hundreds, and would put them
    all into every editor;
  - A dynamic import's preload list leaves out the chunks its importer already loaded
    (`build.modulePreload.resolveDependencies`, `apps/web/config/preload-deps.ts`): Vite
    lists every static dependency of the imported chunk, and in a large editor chunk each
    `import()` of a part that imports back from it repeated the editor's own dependencies
    and their file names (Docs' chunk named 97 files, 60 of them already loaded; measured
    on the 2026-11-12 beta build, about 0.7 KB Brotli of Docs' first open). Stylesheets stay
    as Vite lists them. Acceptance (`apps/web/tests/preload-deps.test.ts`): `leaves out
what the importing chunk already loaded and keeps the imported chunk's own`;
  - A lazy chunk's code names only the files it imports itself
    (`output.hoistTransitiveImports: false`, `apps/web/vite.config.ts`). By default Rollup
    adds a bare `import "./x.js"` for every file those bring along, so that the browser asks
    for them early; Vite's preload list, and the shell's opening lists, name them already. The
    build of 2026-12-24 held 27,882 such imports in 3,063 chunks: 13.0 KiB Brotli of the image
    editor, 4.6 KiB of Slides' and Design's first open, and each new small shared chunk added a
    line to every chunk above it. Neither the order in which modules run nor that of the
    stylesheets depends on them, as Rollup puts them after a chunk's own imports. Acceptance
    (`apps/web/tests/preload-deps.test.ts`): `a lazy chunk names only the files it imports
itself, and its preload list all of them`;
  - Docs bundles English only and loads another language's dictionaries on demand
    (editors.md, Docs, First open);
  - an engine an editor reaches only on a later action stays out of its opening: the font
    subsetter and its WASM (Docs PDF export) are among Docs' likely parts
    (`likelyAfterOpen`), the parts Sheets imports on first use.
    What stays: the Sheets xlsx engine WASM is the workbook model, and a blank workbook
    is made by it; the PDF editor draws even a blank page with PDFium. Both compile while
    they stream (`WebAssembly.instantiateStreaming`, the prefetch worker's
    `compileStreaming`) and are served compressed (`application/wasm`; Cloudflare
    compresses it, a local `vite preview` does not, so local wire sizes of WASM overstate
    a deployment). `node tools/measure-first-open.mjs <preview URL> [dist] [--save-data]`
    measures each editor's blank first open in a cold Chromium profile: every request the
    page and its service worker make, those that downloaded a body, the distinct files and
    their Brotli size.

- **Common actions** (owner-approved bundle regroup, 2026-11-28). The first-open model does
  not see what a part loaded on use costs the first time: its static import closure
  (`.vite/manifest.json` → transitive `imports` and `css`), not its own size. `tools/check-web-build/actions.mjs`
  (`COMMON_ACTIONS`) prints, for each named action (a Docs chart drawn, an .md, .txt or .html
  file opened, Save As Markdown, HTML and PDF export, Print, the Insert tab, the Navigation
  pane, the equation parser, the AI panel; Slides' Present, Export, Print, Elements panel,
  template gallery and first page-turning wheel; Design's website parts; Sheets' preview of a
  fly-through template; Email's HTML body), the files and Brotli KiB left to fetch after the
  opening and the shell, and again after the likely list, including each list's static
  imports. It fails nothing; a change that
  makes a common action dearer than before says why in its commit. The batch39 build 7
  baseline is kept in `../tmp/bundle-regroup/baseline.txt`. Acceptance
  (`tools/tests/check-web-build-actions.test.mjs`): `a lazy part's cost is its static
closure minus the opening`, `the likely list makes an action free once the idle prefetch
has run`, `an action whose module is not in the build is reported, not failed`. Docs draws a
  chart and opens a text file without pdf-lib (architecture.md, Chunk grouping rules;
  `apps/web/tests/shared-helpers.test.ts`: `Docs draws a chart and opens a text file without
pdf-lib in the chunk`; `tools/tests/check-web-build-lazy.test.mjs`: `no pdf-lib in
docs-text's static closure`, `Docs fails the build when its navigation pane, text-file or
chart parts enter the opening`).
- Docs first open: the JavaScript and CSS of `firstOpen.docs` (`gladoffice-build.json`) is
  at most 950 KiB Brotli (`DOCS_FIRST_OPEN_BROTLI`; 950 KiB since 2026-12-24, 947 KiB since the context menu's inset focus
  ring, owner decision, 2026-12-11, measured 968,830 B; 946 KiB since the Docs agent surface
  loads on use, 2026-12-08, measured 953,160 B; 947 KiB from build 34, Settings › Region and
  the Docs agent parity ops with the rest moved to on-use loading; 946 KiB
  until command search's button, key and ribbon command ids, owner, 2026-11-20; 947.5 KiB
  until the math-latex converters, 2026-11-26; 956.5 KiB until batch37's merge composition,
  Word r3 style CSS and the gladdoc/gladsheet version notice, measured 980,525 B,
  coordinator, 2026-11-26; 958 KiB until `parse.ts` stopped computing LaTeX at open,
  measured 971,737 B, 2026-11-27; 949 KiB until batch38 loaded the HTML export on use,
  measured 968,323 B, rounded up, 2026-11-27).
  On 2026-11-10 loading other languages' dictionaries on demand took it from 1,595,340 B
  to 1,173,083 B. On 2026-11-12 loading on use what the opening does not show took it
  from 1,177,966 B (1,150.4 KiB, 64 requests) to 940,170 B (918.1 KiB, 57 requests).
  Acceptance: `Docs first open stays within its Brotli budget`, `Docs first open holds
none of the parts it loads on use` (`tools/tests/check-web-build.test.mjs`).
  What Docs loads only on use, outside its first open:
  - the EMF/WMF and TIFF picture decoders, on both the main thread and the parse
    worker, for a document that has such pictures (`docx-engine/src/glad/image-decoders.ts`).
    Acceptance: `a document without EMF, WMF or TIFF pictures does not load the decoders`
    (`packages/docx-engine/tests/lazy-image-decoders.test.ts`);
  - the MathType and Equation Editor reader and the SmartArt outline reader, on the parse
    worker, for a document that has such equations or diagrams, and the SmartArt layout engine
    and node actions on the page, with the SmartArt Design tab, the Insert tab or the agent
    (2026-12-30). A reader that cannot be fetched leaves the equation's preview picture and the
    diagram's drawing. The writer of SmartArt loads with a save that needs it. All are kept for
    offline use, the workers' copies and the page's (`docxReaders`,
    `apps/web/src/kind-build-rules.ts`). Acceptance:
    `a document without old equations or SmartArt loads neither reader`
    (`packages/docx-engine/tests/glad/ole-equations.test.ts`);
  - the save plan and its cell writer load with `doc-bytes.ts` in `docs-text`, fetched while
    idle for offline saves and recovery copies. Review and the assistant load the same plan
    with their lazy commands to report which tracked changes remain. Acceptance
    (`apps/web/tests/shared-helpers.test.ts`): `Docs keeps the save plan offline without
loading it on first open`;
  - the engine's save (`docx-engine/src/patch.ts`), which the page needs only when the save
    worker cannot start, and for Markdown and HTML files: `renderer/doc-bytes.ts` in
    `docs-text` imports it statically, so it comes with that chunk while idle and is in the
    offline copy. The opening reads single parts with `docxPartBase64`, which is in
    `glad/read-part.ts` for this reason (2026-12-22) and inflates the one part itself, without
    JSZip (2026-12-24);
  - the page's own copy of the engine's parser (`docx-engine/src/parse.ts`) and JSZip
    (2026-12-24, about 100 KB). The parse worker reads every opened file and makes and reads
    every new document (`parseBlankOffThread`, `renderer/parse-off-thread.ts`); the page parses
    only when the worker cannot, or for a new document while the worker still reads a file, through `renderer/engine-on-use.ts`, which is in `docs-text`
    and so comes while idle and is in the offline copy. When it cannot load, the open fails with
    the worker's own reason. The small helpers of large engine modules that the opening calls
    (`glad/drawing-images.ts`, `glad/field-code.ts`, `glad/page-helpers.ts`) get instances of those
    modules to themselves, of which the build keeps the helpers only
    (`apps/web/config/engine-slices.ts`), as upstream's text does not move to other files.
    Acceptance: `the Word engine's page helpers bring neither its parser nor a module variable`,
    `a module variable is a let, or a const that starts empty` (`apps/web/tests/engine-slices.test.ts`), `a new document is made and parsed in the worker`,
    `a new document does not wait for a file the worker still reads`,
    `a new document is made on the page after a worker crash, which loses a file`, `a file the
worker refuses shows the worker's reason when the page's parser cannot load`
    (`apps/docs/tests/parse-off-thread.test.ts`);
  - the worker that reads Markdown and HTML (`markup-worker` with `marked`), which starts with
    a paste or such a file (`docsWorkers`, `apps/web/src/kind-build-rules.ts`);
  - the agent's field ops (docs-shared-agent.md, List numbering, Laziness and budget);
  - the checks and changes of the agent's text and table ops, in `docs-text` (2027-01-01,
    14 KB). The ribbon's own ops and the editor's table commands open with the small parts they
    share with them (`ai/ops/shape.ts`, `ai/ops/paragraph-runners.ts`, `editor/table-grid.ts` of
    `@gladoffice/docs-core`). Acceptance (`apps/web/tests/shared-helpers.test.ts`): `the agent's
table and text ops are in Docs' idle chunk, never in its first open`;
  - the ribbon tabs but Home, the dialogs, the side panels but Find and the ink layer (editors.md, Docs,
    First open), which the idle preload fetches for an open Docs tab (shell.md);
  - React, which only the editors written in it load: its own chunk (`react` in
    `sharedLibraryChunk`, `apps/web/config/shared-library-chunk.ts`), and Docs imports `@gladoffice/ui`
    by subpath, never its index, which also re-exports React components;
    before, React and `@gladoffice/ui`'s shape gallery and shape clip paths sat in the
    chunk Docs and Sheets share (`fonts`), so Sheets now opens with React on its own and
    the two shape modules as one chunk (`shapes`, `apps/web/config/shared-helpers.ts`;
    Docs loads it on use, for its Insert tab): Sheets opens with 32 files (2026-11-12,
    from 30), within its budget of 34. Acceptance: `the shape gallery and its clip paths
are one chunk, and nothing else joins it`;
  - the pptx writer (`pptx-engine/src/generate.ts`), which the `@gladoffice/pptx-render`
    index brought in: Docs takes `imageSizeFromBytes` from `@gladoffice/pptx-render/image-dpi`;
  - the language detector of the HTML and EPUB exports (`@gladoffice/templates/detect-lang`).
- Slides first-open CSS (coordinator, 2026-11-15): the CSS files of `opening.slides` in
  `editor-preload.json` (the artboard editor's opening, which Design and Website & App
  share) are at most 17,920 B Brotli together (`SLIDES_FIRST_OPEN_CSS_BROTLI`: the measured
  size plus about 3 %; 17,760 B until the owner's unified Keyboard shortcuts button, 17,810 B
  until the owner's Settings button, both 2026-11-20), Brotli quality 11 as in `gladoffice-build.json` → `sizes`.
  Removing Tailwind (2026-11-15) gave every component its own scoped rules and took this
  list to 26,833 B (the editor's own `mount-*.css` 178,063 B raw, 17,284 B
  Brotli). Loading what the opening does not show when it is first shown (editors/design.md,
  First open) and one shared class for each repeated rule set (`editor.css`) took it to
  17,245 B (`mount-*.css` 65,255 B raw, 7,381 B Brotli). Measured in the page as
  well (every CSS response of `/new/pptx` in Chromium, the shell's Home CSS included):
  26,703 B before Tailwind was removed, 35,712 B after, 26,124 B now. Acceptance: `Slides
first-open CSS stays within its Brotli budget` (`tools/tests/check-web-build.test.mjs`).
- Fonts the browser draws are WOFF2 (owner decision, 2026-11-10; fonts.md, Bundled
  metric-compatible faces): no `@font-face` rule in the built CSS names a TrueType or
  OpenType file. TrueType files are downloaded only by an export that embeds them.
  Checked by `tools/check-web-build.mjs`; acceptance: `a TrueType file in a built
@font-face rule fails the build check`. Measured on 2026-11-10 (Chromium, Docs, cold
  cache): see `TODO.md` (WOFF2 bundled faces) for the font bytes before and after.
- Pictures the browser loads are WebP (owner decision, 2026-11-10; architecture.md,
  Pictures are WebP): no PNG, JPEG, GIF, AVIF or other raster file in `dist` or a site
  built beside it, except the app icons and the share pictures `RASTER_EXCEPTIONS` lists.
  Checked by `tools/check-web-build.mjs`; acceptance: `a raster picture that is not WebP
fails the build check, except app icons and share pictures`.
- A browser tab downloads no editor code while a page loads, on hover, or while the
  user is busy. After 10 s idle on a fully loaded page, on an unmetered connection only,
  it preloads the opening files of Docs, PDF and the artboard editor (Slides, Design,
  Website & App) and of the editors this browser used before, at low priority, a few
  files at a time, giving way to any editor that opens (shell.md, No editor before the
  first open → Idle preload of the main editors; owner decision 2026-11-10). A first
  visit without history preloads about 6 to 7 MB (Brotli).
- Docs PDF export: the 38-page `fixtures/docs/27-long-document.docx` in at most 5 s on an
  idle machine (0.15 s a page), output unchanged (docs/spec/docs-pdf-export.md, Speed). The
  unit tests guard its causes rather than the clock: no computed style read per element of a
  page picture, a copy measured only after pruning, each document block scanned once for
  fonts, each repeated word laid out once.
- Sheets first open: the JavaScript and CSS that opening a workbook downloads (the static
  import closure of the Sheets island, `gladoffice-build.json` → `firstOpen.sheets`, without
  the xlsx engine WASM) is at most 1,665 KiB Brotli (1,664 KiB until command search's button,
  key and ribbon command ids, 1,704,016 B, owner, 2026-11-20). On 2026-10-15 the function catalogue
  and AI split reduced it from 1,708.0 to 1,624.0 KiB (84.0 KiB saved); before the
  original 2026-10-12 split it was 2,311 KiB. Chunks reached through `import()` do not
  count; an opened Sheets fetches its likely ones (Save, Print, the Home tab's dialogs)
  while idle once it has mounted, and the installed app all of them (`editors.sheets`,
  the same list as `editor-preload.json`). The print layout (`print-html`, `print-visuals`) loads on the first
  print, PDF export or AI render (2026-11-05: Sheets display fixes had taken first open to
  1,704,909 B, 973 B over; 1,699,700 B after, 4,236 B under). The workbook visuals
  (`WorkbookVisuals.tsx`) load when a workbook has charts, pictures, shapes or sparklines
  (editors/spreadsheet.md, Sheets chrome, First open; 2026-11-10: the shared zoom group, DBNum numerals
  and chart data tables had taken first open to 1,706,885 B, 2,949 B over; 1,684,133 B
  after, 19,803 B under; the visuals chunk is 24,800 B; with one Svelte runtime chunk,
  1,681,737 B). Find and Replace (Univer's find plugins and the app's find bridges) loads
  on its first use, fetched while idle (editors/spreadsheet.md, First open; owner decision,
  2026-12-13: first open was 1,704,326 B, 634 B under). The build emits Univer's two
  empty permission list illustrations and the numbered and bulleted list
  previews as local WebP files. Only the panels and pickers request them, and Sheets
  keeps them offline. The protection background stays in the grid code.
  Acceptance: `empty permission lists load their pictures from Sheets' offline files`,
  `list pickers load their previews from Sheets' offline files`
  (`apps/web/tests/editor-preload.test.ts`). The first-open budget is checked by
  `tools/check-web-build.mjs`; acceptance:
  `Sheets first open stays within its Brotli budget`, `Sheets first open excludes the print
layout`, `Sheets first open excludes the workbook visuals`, `Sheets first open excludes Find
and Replace`.
- Template catalogue and search data are budgeted **per category** (owner, 2026-10-21), the
  way the browser loads them: a category gallery fetches `catalog/<category>.json` (and the
  reader's names file, `catalog/<category>.<lang>.json`), a search in it adds
  `search/<category>.idx`, its `.cjk` for a CJK query and the lexicon shards the query needs.
  The search text in `search/<category>.json` is the fallback. Each file is
  compressed, cached and reused on its own. The ceilings, Brotli quality 11, each file
  alone (`CATALOGUE_BUDGETS` in `packages/templates/scripts/catalog-files.mjs`): a category
  catalogue or names file below 500 KiB (512,000 bytes), a category search file below
  1,024 KiB, a per-language shard (`search/lexicon.<lang>.<n>.json`, `search/looks.<lang>.json`, `search/uses.<lang>.json`) below
  128 KiB, and the global summary with the Home shelf candidates below 250 KiB together.
  The category ceilings are sized for the planned 2,000 presentations, the largest
  category: about 110 bytes of catalogue and 450 bytes of search data each (owner,
  2026-10-17: the 100 and 512 KiB first set on 2026-10-15 did not allow for the planned
  counts; with 1,108 templates Presentation reached 120 KiB of catalogue and 555 KiB of
  search data, half of it the category's lexicon). Never raise them to fit growth: a
  category that outgrows one is split or its data trimmed. One exception, by the owner
  (2026-10-24): the catalogue ceiling went from 256 KiB to 500 KiB when Dot's package B
  brought Presentation to 2,267 templates and 279 KiB, instead of splitting the file. A
  category catalogue loads only when its gallery opens, the extra ~23 KB cost nothing
  measurable, and the growth expected (about 1,120 more of Dot's templates and about 308
  Codex templates) reaches about 360–380 KB, which 500 KiB leaves room for. There is no
  ceiling over all categories: the earlier 700 KiB for catalogue data and 1,800 KiB for search data were
  dropped on 2026-10-21, when 7,214 templates had brought the search data, measured as
  one merged file the browser never downloads, to 1,799.5 KiB. The global summary holds
  only id, category and available text translations, with a separate small set of Home
  shelf candidates. `tools/check-web-build.mjs` fails a build with a category file over
  its ceiling, prints each category's sizes (Brotli and gzip) and the totals of All, and
  rejects category data bundled as JavaScript and missing category files in either mode.
  Acceptance: `category files cover every template without duplicate metadata`,
  `catalogue payloads stay within their Brotli budgets` (unit), `each category's template
data stays within its Brotli budget` and `each category needs both prebuilt files within the served size ceiling` (`tools/tests/check-web-build.test.mjs`).
- Lexicon terms use stable hash buckets within each language, numbered from zero in
  `search/lexicon.<lang>.<n>.json`. `lexicon-shards.json` records each language's bucket
  count. Generation starts with one bucket and doubles the count until every file is
  below the unchanged 128 KiB Brotli ceiling (quality 11); an individual term that
  cannot fit fails generation and must be trimmed. Terms of one concept may live in
  different buckets and are merged without losing synonyms. The browser and CLI select
  buckets from folded query terms, including whitespace phrases and the substrings
  used by CJK query expansion, then cache and reuse each bucket. Language selection
  remains the UI language, the query's writing systems and the Latin fallback.
  Acceptance: `growing lexicons split into numbered shards below the unchanged budget`,
  `queries load only their numbered lexicon shards and reuse them`,
  `numbered shards preserve phrase, diacritic and unspaced CJK search`,
  `CLI search reads only numbered lexicon shards needed by its query`,
  `Thai gallery search loads only the required numbered shard` (Chromium E2E).
- **Template library** is the sum of its categories and has no budget of its own: browsing it
  fetches the 32 category catalogues, and a search in it the 32 category index files
  (`search/<category>.idx`, the words counted at build time; the search text only as a
  fallback), in parallel, only when the reader chooses All or searches from Home (never on Home's
  load or when the search box takes focus); a category file already fetched for a
  category view is reused, and the template service worker keeps each one for offline
  use. Numbers below are of the search text, which a search fetched until 2026-11-29; the
  index files, which a search fetches now, are in editors/design.md, Templates › search
  index › Prebuilt, and their budget is below. With 7,214 templates (2026-10-21) browsing All fetches 935.8 KiB Brotli
  (1,209.7 KiB gzip) of catalogue, and its first search 2,104.7 KiB Brotli (2,835.3 KiB
  gzip) of search data plus the lexicon shards of the query (69–101 KiB each; none for
  an English word under the English interface, 352.9 KiB for a Chinese one): 3.0 to
  3.3 MiB together. The largest category, Presentation (1,686 templates), is 192.3 KiB
  of catalogue and 467.1 KiB of search data, Whiteboard (54) 8.3 and 19.8 KiB. On the local
  preview (Chromium, no throttling, nothing cached) a first search in All shows results
  1.7 s after Enter for an English word and 2.8 s for a Chinese one, indexing included. With
  11,688 templates (2026-11-10, idle machine, the data already fetched) the first search's
  results take 0.75–0.79 s in Chromium for a Latin query and 1.0–1.1 s for a CJK one, and a
  CJK search after a Latin one 0.3 s (before: 2.2 s, 3.3–3.4 s and 3.2–3.4 s). Budget: a first
  search within about 1 s on an idle machine, a first CJK search at most about 1.5 times a
  first Latin one (editors.md, Templates › search index; compare CPU time or alternated
  runs, since wall-clock time on a loaded machine says little). Search
  data costs about 300 bytes Brotli per template. Both template-site build modes generate the
  64 index files in 10–20 s of one core from the catalogue and search text. Dev checkouts and
  the CLI search the text. The prebuilt index (design.md, Templates ›
  search index › Prebuilt) costs about 246 bytes gzip per template in `.idx` (12,258
  templates, 32 categories: 3,016,713 bytes, Presentation the largest with 673,719) and
  181 in `.cjk` (2,215,572 bytes, fetched only by a query with CJK); a category's `.idx` and
  `.cjk` each stay under 1,024 KiB (`tools/check-web-build.mjs` fails over it, as it did for the
  search text). A first search in All is bounded by CPU time, not by bytes: first results
  within 1.5 s and all of them within 3 s on a mid-range laptop (owner, 2026-11-26;
  `node tools/measure-template-search.mjs <preview URL> --runs 3`, also with
  `--cpu-throttle 4`, on an idle machine and the final build). `node --import tsx
tools/bench-template-search.mjs` compares two builds in a Node process by CPU time
  (2026-11-29, load 15–17: "birthday" in All 10.1 s → 3.3 s, the Chinese word for birthday 9.3 s → 3.5 s).
  Acceptance: `a search in All
fetches each category's own index file and no combined file` (`e2e/web/catalog-split.spec.ts`).
- Search data never repeats what the catalogue already holds: a translated tag equal to
  one of the template's own tags (ignoring case) is left out, since search puts both in
  the same field (2026-10-21: 12,071 tags, 1,831.1 KiB → 1,799.5 KiB of merged search
  data). With the per-category budget they would fit again (+36 KiB over all categories,
  Presentation 467 → 472 KiB) but stay out on their own merits: they change no result
  set, only add a second count of the same word to templates whose French or Chinese tag
  happens to be spelled like the English one, which reordered 29 of 68 recorded queries.
  Acceptance: `search data does not repeat a template's own tags`.
- History: with 4,079 templates (2026-10-15), the previous global catalogue was 404.8 KiB;
  search extras were 884.5 KiB and the lexicon 364.8 KiB. The summary and Home shelf
  candidates then totalled 77.8 KiB. With 5,718 templates (2026-10-19) the summary is
  72.1 KiB; the shelf candidates went from 39.7 KiB (each language's single pick, with
  full metadata) to 56.2 KiB for the daily rotation's pools of 10 per category and
  language (shell.md, Home › Templates › Home strip), 128.3 KiB together, after keeping
  only what a card reads and names only in the languages whose pools hold the template
  (with every field and name the same pools would be 215.5 KiB). Opening Poster then
  added 22.2 KiB of metadata; searching that category added 273.0 KiB, including its
  lexicon. Since 2026-10-19 the categories share the
  lexicon instead of each carrying the concepts it uses (the 31 copies had summed to
  5,400 KiB for a 364.7 KiB union). It originally came in one shard per language,
  each below 128 KiB: after the lexicon grew to 4,791 tag
  concepts and the 1,108 styles (2026-10-19, Sol 6.1), one file would have been
  1,429 KiB. Since 2026-10-26 numbered hash buckets split languages as they grow.
  A search loads the needed buckets of the UI language (for English only its small shard
  of style and look search terms, loaded by any query with a Latin letter; its other
  concepts are the keys), those of the writing systems a query uses (Han and kana: the
  Chinese, Japanese and Korean shards), and, when a Latin word matches nothing, the
  Latin-script ones. Concepts no template can match are left out. With 5,718 templates
  the 26 shards were 55–84 KiB (1,788.5 KiB together), the category search files 1,520.5
  KiB together, Poster's 51.0 KiB and Presentation's 291.7 KiB. Acceptance: `loads the
shards of the query's writing system`.
- The summary and Home shelf candidates are stored in columns since 2026-11-23
  (architecture.md, Templates › Summary format): with 12,101 templates and every one
  scored for importance, `index.json` went from 173.1 to 149.1 KiB Brotli and
  `shelf.json` from 75.4 to 46.5 KiB, 248.5 KiB → 195.5 KiB together, with the same data,
  against the unchanged 250 KiB. Template ids are most of what is left (about 130 KiB:
  some 11 bytes each).
- Stylepick picker (stylepick.md §7.1, editors/design-styles.md › Style picker, Design panel): the picker
  entry is code only, its chunk at most 20 KB gzip; per language its data files, served
  beside the template files (`stylepick/<hash>/picker/`), are at most 80 KB gzip for
  `browse-<lang>.json`, 320 KB for `search-<lang>.json` (owner decision, 2026-11-09: every
  keyword, tag word and category name in the language and English; fetched on the first
  keystroke in the picker only) and 32 KB for
  `style-names-<lang>.json`, a template preview's style names (gzip level 9; on 2026-11-01,
  with 1,106 styles, 15.3 KB for English to 21.6 KB for Thai gzip, 13.3 to 18.8 KB Brotli).
  `tools/check-web-build.mjs` fails a build over any of them, or without the English browse
  or style names file. Neither stylepick nor the picker dialog (`packages/artboard/src/stylepicker/StylePicker.svelte`
  and the modules only it uses: its cards, search, filters, virtual grid and lists) may be
  in the initial JavaScript or in the chunk that holds the template catalogue index.
  Acceptance: `picker chunks stay within their gzip budgets`, `stylepick and the picker
dialog stay out of the shell and the catalogue index`.
- Stylepick prompts (stylepick.md §8.1): the code-only prompt entry loads on the first
  copy or AI tool call through `apps/web/src/stylepick-prompt.ts`, at most **20 KB gzip**.
  It holds the English strings; each of the other 20 prompt languages' strings is a chunk
  of its own, loaded when a prompt in that language is made, each within the same budget
  (owner decision, 2026-11-04). Checks cover every language from the strings registry. Its bucket hash helper is shared outside the engine so prompting does not split or
  load engine code. It stays out of the initial JavaScript and the template catalogue index, covered by
  the same stylepick checks. Acceptance: `prompt chunks stay within their gzip budget`.
- Image library (editors/design-styles.md › Library pictures; packages/templates/IMAGES.md §12): the
  browser index is static files beside the template files (`library/index.json` and one shard
  per style group, plus the `extra-<n>` shards of the pictures that are not suggested and
  the `<shard>.text.json` sentence files, 2026-11-11, and the keyword shards `keywords-<n>.json`, 2026-11-30, each at most 24 KB, and
  the pictures' texts `alt.<lang>.<n>.json`, 2027-01-01, one file read when a library picture is put in), each
  at most **48 KB gzip** (level 9),
  loaded only when Replace image is opened (its Suggested list; never the extra shards)
  or the image editor's library browser is opened (all shards; a sentence file at its
  first tooltip; the keyword shards a query needs at its first search). The module that loads and ranks them (`packages/templates/src/picture-library.ts`)
  is a chunk of its own: never in the initial JavaScript or the chunk with the template
  catalogue index. `tools/check-web-build.mjs` fails a build over any of these, or without
  `library/index.json` or a keyword shard it counts. Acceptance: `picture index shards stay within their gzip budget`,
  `the image library stays out of the shell and the catalogue index`.
- Stylepick engine chunk (editors/design-styles.md › Changing design items): `@gladoffice/stylepick/engine` is
  code only (its style data is static files, stylepick.md 5.8.11) and loads on demand as one
  chunk (`apps/web/src/stylepick-engine.ts`) of at most **42 KB gzip** (40 KB until 2026-11-06; owner decision, after the
  entry reached 41,487 B with the navigation colours of `artboard/src/text/nav-state.ts`). The preview worker
  imports that same file by the URL the page sends it, so its load is an HTTP cache hit. Start
  blank (`@gladoffice/stylepick/engine/blank`, stylepick.md 5.8.13) is the one part allowed a
  chunk of its own beside it, loaded on the first Start blank: only the style site's `/new` link
  uses it, the preview worker never does, and the entry's size moves with Rollup's shared chunks
  (40.9 KB gzip on 2026-11-03, 19.7 KB on 2026-11-05), so editing does not carry it. A
  worker that bundles its own copy, the engine entry in two chunks, a second Start blank
  chunk, or a chunk over budget fails
  `tools/check-web-build.mjs`. Acceptance: `the engine chunk is one file shared with the
preview worker, within its gzip budget`.
- Sheets opens without the English function-description catalogue or AI planning and
  execution surface. The catalogue loads on first formula editing or browsing Insert
  Function, including editing an existing formula in the grid or formula bar, and when a panel's
  formula field (data validation, conditional formatting) gets a formula. Loading
  refreshes Univer's registered descriptions and the current autocomplete/help popup.
  Live language changes keep translated descriptions, with English fallback for
  languages without Univer packs.
  AI readers, planning and execution load on the first agent request; shared manual
  editing and undo helpers stay available independently. Nor does it open with opentype.js
  (50 KB Brotli): Univer's renderer imports it for a text shaping nothing asks for, and with
  the browser's permission to see the installed fonts it read every font's file at each opening;
  `patches/@univerjs%2Fengine-render@0.25.1.patch` takes both out, and a new Univer needs the
  patch again unless it does so itself. Acceptance:
  `Sheets first open excludes the function catalogue, the AI surface and opentype.js`,
  `the grid reads no installed font file where the browser lets the page see its fonts`
  (`apps/sheets/tests/grid-reads-no-font-files.test.ts`),
  `formula descriptions load on demand and follow every UI language`,
  `a formula in a rule's field loads the descriptions, a selected cell's does not`,
  `first formula editing loads autocomplete without another keystroke`,
  `first formula editing loads parameter help without another keystroke`,
  `an existing formula opens help from the formula bar after language changes`, and
  `Insert Function loads descriptions before browsing and applies the formula`.
- Static output must fit Cloudflare Pages, per project: no more than 20,000 files and no
  file over 25 MiB, for the main site (`dist`), the template site (`dist-tmpl`), the
  picture sites (`dist-img`, `dist-img<N>`) and the font site (`dist-font`). Checked by `tools/check-web-build.mjs`. The default E2E run
  uses a build that serves the templates and fonts from its own `templates/` and
  `fonts/` folders; the deployed modes are covered by `e2e/web/template-site.spec.ts`
  and `e2e/web/font-site.spec.ts`, and by any suite run against a build with
  `GLADOFFICE_TEMPLATES_URL`, `GLADOFFICE_IMAGES_URL` or `GLADOFFICE_FONTS_URL`
  (`docs/spec/architecture.md`, Templates, Pictures site and Fonts site).
- Lighthouse desktop on `/`: performance 95 or higher, and accessibility 100.
- CI checks the paint and Lighthouse budgets with `tools/check-web-performance.mjs` on
  its Lighthouse report (`tools/tests/check-web-performance.test.mjs`), and the
  initial-shell budget with `tools/check-web-build.mjs` after every web build.

## Code

- **KISS.** One way to do a thing. A file over about 800 lines or a component with many
  unrelated states is a smell; split it while you are working in it.
- **File size** (architecture refactor, 2026-11-15). An own source file (`.ts`, `.tsx`,
  `.js`, `.mjs`, `.cjs`, `.svelte`, `.astro`, `.css`, tracked in git under `apps/`,
  `packages/`, `tools/` and `e2e/`) has at most 1,000 lines; a test file (`*.test.*`,
  `*.spec.*`, anything in a `tests/`, `test/` or `__tests__/` folder, and all of `e2e/`) at
  most 2,000. Tests count, with the higher ceiling: a giant test file is as hard to find
  one's way in and as conflict-prone as a giant module, but tables of cases and fixtures
  legitimately make tests longer. Not counted: the 11 engine packages (upstream code),
  generated files (a `generated/` folder, `*.generated.*`, or a `Generated by`,
  `@generated` or `Do not edit` comment, the comment starting with it, in the first six lines), vendored code
  (`vendor/`), test snapshots (`snapshots/`, `__snapshots__/`), dictionaries (any
  `i18n/`, `locales/` or `translations/` folder inside a workspace; the `packages/i18n`
  workspace itself is code; such a folder holds dictionaries, so its few code files stay small) and every other extension (JSON and other data). The files that
  were over when the rule came in are listed in `tools/file-size-allowlist.json` with their
  line count: such a file may shrink but never grow past its count, and an entry whose file
  is gone, no longer counted or back under its ceiling is stale and fails the check, so the
  list only shrinks. `bun run check:file-size` (`tools/check-file-size.mjs`, in CI) reads
  the files from `git ls-files`, so a file a sparse checkout leaves out is skipped and its
  entry never stale. `--update` rewrites the list from the tree, lowering counts and
  dropping stale entries (run it when merging branches that split files); only
  `--update --add` adds a file or raises a count, and that needs the owner's reason in the
  commit message. Acceptance (`tools/tests/check-file-size.test.mjs`):
  `own source files stay under the ceiling or within their allow-listed count`,
  `counts own source, tests and e2e, not engines, generated, vendored or dictionary files`,
  `recognises a generator's header in the first lines only`,
  `counts lines like wc -l plus a last line without a newline`,
  `reports a file over the ceiling, a grown allow-listed file and stale entries`,
  `skips a file the sparse checkout leaves out and never reports its entry stale`,
  `update lowers counts and drops stale entries; only --add adds or raises`.
- **One copy of each job** (owner, 2026-11-15; AGENTS.md, Search before you write a helper).
  `bun run check:duplicates` (`tools/check-duplicates.mjs`, in CI) runs jscpd (`.jscpd.json`)
  over `apps/` and `packages/` without the engine packages, generated files, dictionaries
  (`i18n/`, `locales/`), tests, fixtures, vendored code and the template library. A clone is
  15 lines and 80 tokens or more, in files of any length. Two limits on the duplicated share of lines: **code** (every
  format but CSS, the scripts and markup of Svelte files included) at most 0.08 %, and
  **CSS** (stylesheets and Svelte `<style>` blocks) at most 1.83 %: the Tailwind removal left
  2.8 %, and the shared artboard and PDF classes took it to 1.7 % (2026-11-15); the reuse
  audit's third wave measured code 0.07 % and CSS 1.73 %, and the limits sit just above
  (2026-11-16); the dedupe of 2026-11-28 (24 clones moved into one helper each) brought code to
  0.03 %, so about 0.05 % of headroom is free for the next change, and the limit stays. A failure
  lists the largest clones. One scan takes about 2 seconds (jscpd 5). Acceptance
  (`tools/tests/check-duplicates.test.mjs`):
  `splits jscpd's figures into code and CSS`, `fails only past a limit and names it`,
  `lists the largest clones first`.
- **Sheets style writes keep formulas** (owner, 2026-12-08: a review finding a tool can decide becomes a check). `bun run check:sheets-style-writes` (`tools/check-sheets-style-writes.mjs`, in CI and `test:affected`) refuses, in `apps/sheets/src` (Svelte markup expressions included), a Univer `setValue` whose argument has `s` as its only key and a `setValues` holding such a cell: the write rewrites the cell and Univer drops its formula (found twice on 2026-12-08). Style goes through the facade's style setters or `setRangeStyleKey`; the script's `ALLOWED` list holds the known sites with a reason and only shrinks. Acceptance (`tools/tests/check-sheets-style-writes.test.mjs`): `refuses setValue and setValues cells that carry only a style`, `allows writes that carry a value or formula, and style setters`, `the tree passes`.
- **Blocked storage** (2026-12-11: Docs and Sheets crashed at start with only localStorage
  blocked). Where the browser refuses site data, reading `localStorage` or `sessionStorage`
  throws a SecurityError, and so does `typeof localStorage`; IndexedDB may still work, so the
  app opens. A preference goes through `@gladoffice/platform/local-pref` (`readLocalPref`,
  `writeLocalPref`, `removeLocalPref`; `localPrefs`, the same as a storage, for code that takes
  one), which reads blocked storage as unset and keeps a write or removal the storage refuses
  (blocked, missing or full) in memory for the visit, until the storage holds something else
  (a stored write, another tab, a settings import, storage back); any other
  read of either global sits inside the `try` block of a try statement in the same function.
  `bun run check:storage-access` (`tools/check-storage-access.mjs`, in CI and
  `test:affected`) reads the scripts of own `.ts`, `.tsx`, `.js`, `.mjs` and `.svelte` files
  under `apps/` and `packages/` (no engines, no tests, no strings) with the TypeScript parser.
  A read is the bare global unless a local binding of that name is in scope, or `window`,
  `globalThis` or `self` with a dot, a literal in brackets or destructuring. The files with
  reads outside a try are in `tools/storage-access-allowlist.json` with a count and a reason;
  the list only shrinks, also against the base branch's list (the base as
  `check:native-controls` resolves it). Acceptance:
  - `packages/platform/tests/local-pref.test.ts`:
    `blocked or missing localStorage reads as unset and a write is no error`,
    `with localStorage blocked a write and a removal last for the visit`,
    `a write the storage refuses is kept for the visit, and a later stored write wins`,
    `what another tab or a settings import stores wins over the visit’s copy`;
  - `apps/docs/tests/paste-options.test.ts`:
    `blocked localStorage reads keep-source and a choice lasts for the visit`;
  - `apps/sheets/tests/blocked-storage.test.ts`:
    `the status bar shows the default statistics and a change is kept for the visit`,
    `saving as CSV asks about the text format instead of failing, and Don’t ask again holds`,
    `find history starts empty and every query is kept for the visit`;
  - `tools/tests/check-storage-access.test.mjs`:
    `a storage read outside a try block is counted, typeof included`,
    `a read inside a try block, a type, a property name or a string is fine`,
    `a bracketed or destructured read of a global is counted, a local binding is not`,
    `the allowlist holds a count that may only shrink`,
    `the allowlist may not grow against the base branch`.
- **The computer's locale.** A date, a number or a comparison without a locale takes the
  computer's, so the same document shows other dates (`24/12/2569` in Thai), digits or row
  orders elsewhere. A date written into a document or an export is `writtenDate`
  (`@gladoffice/platform/region`): the document's language or, without one, the Region,
  always Gregorian with Latin digits. An order that is saved or compared takes `'en'`; a list on
  screen, the interface language; a sort of the user's own cells, the Region
  (editors/spreadsheet.md, Region formats). A time a file keeps without its zone (Word's `w:date`, a ZIP
  entry's date, a calendar event without a zone) goes through `@gladoffice/platform/wall-time`.
  `bun run check:locale-calls` (`tools/check-locale-calls.mjs`, in CI and `test:affected`)
  refuses `toLocaleString`, `toLocaleDateString`, `toLocaleTimeString` and `Intl` formats and
  collators without a locale (`undefined`, `null`, `void 0` and `[]` are none), and
  `localeCompare` without its second argument, in `apps/*/src`, `packages/*/src` and
  `apps/desktop/electron`. Acceptance, `tools/tests/check-locale-calls.test.mjs`:
  `a call that takes the computer's locale is refused`,
  `a named locale and the computer's time zone are fine`.
- **Replacement text.** `.replace(from, to)` with a string `to` expands `$&`, `$'`, `$1` and
  `$$` in it, so a user's `US$'000` or a sheet named `a$&b` breaks the part it is written to.
  Text that is not a literal goes in as a function: `.replace(from, () => to)`.
  `bun run check:replacements` (`tools/check-replacements.mjs`, in CI and `test:affected`)
  refuses any other in the file engines, the core packages that write Office files and the PDF
  editor's sources. A string that cannot hold a `$` (a number, an id we make) may stay with a
  comment `replacement-ok: <reason>` on the call's line or the one before. Uses older than the
  check are counted per file in `tools/replacements-allowlist.json`; a count may only fall.
  Upstream's text that an `if (GLAD)` hook leaves idle (UPSTREAM.md) is not read.
  Acceptance, `tools/tests/check-replacements.test.mjs`:
  `a replacement that is a variable or a filled template is refused`,
  `a function, a plain literal or an allow comment with a reason is fine`,
  `only what a hook of ours always leaves idle is passed over`,
  `the counts of older uses may only fall`.
- **Parts loaded with `{#await}`** (2027-01-01: a PDF dialog opened twice and showed nothing).
  With Svelte 5.61, when the content of an `{#await}` block writes state in its `onMount` or
  `$effect` as it mounts, and the block's expression reads that state, the block mounts the
  content again, also when the expression reads it through a `$derived` whose value stays the
  same. A write a moment later does not, nor does state the expression does not read: a plain
  `{#await import('./Part.svelte')}` is safe, inside an `{#if}` on that state too. A part named
  by a store that it writes to is held in a `$state.raw` of its own once loaded (PDF's
  `Dialogs.svelte`). Acceptance (`packages/ui/tests/await-mount.test.ts`): `an await block whose
expression reads nothing its content writes mounts it once`, `an await block that reads a store
its content writes as it mounts mounts it again`.
- **Delete promptly.** `bun run check:dead-code` (knip, configured in `knip.ts`) runs
  in CI and fails on unused files, exports, types and dependencies; an export that its own file
  uses is not reported (`ignoreExportsUsedInFile`, since knip 6). The engine packages
  are analysed for their imports but never reported. knip reads no workspace tsconfig
  (`--tsConfig` names a file that does not exist), so every workspace shares one TypeScript
  program and the check fits Node's default heap (3.6 GB peak instead of 7.4 GB); the one
  import alias, `@/*`, is a knip `paths` entry. An export used only where knip
  cannot follow (through a built bundle, or a `typeof import()` in a test) carries a
  `@public` tag with the reason; an intended second name for an export, `@alias`.
- **Theme tokens only** in UI chrome: every stylesheet and Svelte `<style>` block under
  `apps/` and `packages/` except the engine packages (`check-theme-colors`, with a short
  list of intended exceptions in the script). The artboard editor's components take the
  tokens of `packages/artboard/src/theme.css` (`on-brand`, `scrim`/`on-scrim`,
  `danger`/`danger-strong`, `warning`, `success`, `note`, `show`). A raw colour is a hex value,
  a colour function or a named colour in any declaration but a custom property's. Acceptance
  (`tools/tests/check-theme-colors.test.mjs`):
  `a raw colour in a declaration is refused in every notation CSS has`,
  `tokens, their definitions, comments, names and selectors are no raw colour`.
- **English** in code and tracked docs (`check-english-comments`): no Chinese in a comment, and
  no Japanese or Russian prose; a quoted name or a single glyph of those two is fine.
- **Typed tools** (architecture refactor K2, 2026-11-15). Our own Node tools stay plain
  JavaScript (`.mjs`) and are type-checked with JSDoc: `tsc` with `allowJs` and `checkJs`
  under the strict base settings, except `noImplicitAny` (an untyped parameter stays
  `any`; a type error elsewhere fails). The root `tools/*.mjs` are checked by
  `bun run typecheck:tools` (`tsconfig.tools.json`, part of `typecheck:all`); the template
  package's `scripts/` and `tools/` by its `typecheck` (`packages/templates/tsconfig.tools.json`).
  A fix is a JSDoc type or cast, never a change of behaviour. The globals the tools use
  in a browser page (the render harness's `window.__…` functions, an exported page's
  `TIMELINE`) and `JSON.rawJSON` are declared in `packages/templates/tools/lib/globals.d.ts`.
  A `.d.mts` beside a module is its type for TypeScript importers and lists every export
  they use. A file another change is editing at the time may be left out of a check for
  a while (`exclude`), never for good. Types never grow a file past its line ceiling: a
  module's named types live in a sibling `<name>.types.d.ts`, brought in with one JSDoc
  `@import`, and a cast stays on one line by naming its type there. In the template
  package's check a `catch` variable is `any` (`useUnknownInCatchVariables` off), as in
  plain JavaScript.
- **Links to addresses** (owner decision, 2026-10-29; clicks amended 2026-11-20). In the app
  and in the static pages we ship, every control whose action is to go to an address (a
  route such as `#/settings`, `#/music-lib` or `#/templates/<id>`, a site page, another
  site) is an `<a href>` to that address, so it can be copied as a link. In the app a plain
  primary click may keep the in-app behaviour (a dialog over the current view, the shell's
  own navigation; `plainClick`, `packages/ui/src/plain-click.ts`). The other clicks follow
  the Settings dialog's middle-click choice (shell.md, Home › Links to routes): by default,
  and always in the desktop app, a middle click acts as a plain click on any in-app link,
  and a middle, Ctrl or ⌘ click on a control that creates or opens a document opens it in a
  new GladOffice tab (`inAppClicks`); with "Open links in a new browser tab on middle click"
  on they are the browser's, a new browser tab. Shift and Alt clicks and links to other sites
  are always the browser's. Actions that go nowhere (open a file picker, hide, move, toggle,
  open a menu or popover, run a command) stay buttons. HTML allows no interactive content
  inside `<a>`, so a card that goes somewhere and also holds action buttons is a stretched
  link: its title is the `<a>`, whose `::after` covers the card, and the buttons sit above
  it (`position: relative` and a `z-index`). A single-choice list that only picks a
  filtered view of a page whose view is in its address is a list of links with
  `aria-current="page"` on the current one, not buttons with `aria-pressed`. Links keep
  the look, focus ring, keyboard behaviour and test ids of the controls they replace, with
  `cursor: pointer`; links to other sites open in a new tab with
  `rel="noopener noreferrer"`. Not links: workspace tabs (their ids live only in this
  window), command palette entries (a listbox of commands), the agent panel's citations
  (positions in the open document, not addresses) and the language choices (a live
  switch). Home and the templates side are listed in shell.md (Home, Links to routes),
  the music library in music-library.md (Links, Shell). Acceptance: `a plain primary click
is the only click an app link handles` (`packages/ui/tests/plain-click.test.ts`), `the top
bar brand, AI settings and About are links that handle only a plain click`
  (`apps/web/tests/components/top-bar.test.ts`), `the copied-report notice links to the
GitHub issues in a new tab` (`apps/web/tests/components/error-report-ui.test.ts`), `music
library controls are links to the library route that handle only a plain click`
  (`apps/music/tests/ui2.test.ts`).
- **Licence headers and inventory:** `bun run licenses` and
  `tools/gen-web-notices.mjs`. Reviewed supplements for `@embedpdf/pdfium@2.15.1`
  include the enabled Anti-Grain Geometry 2.3, fast_float and Abseil code's exact
  upstream licence texts, pinned to PDFium's dependency revisions. Do not include
  the unreferenced dragonbox target or bigint, whose XFA build is disabled. The
  build-source review is in `tools/web-notices/README.md`. Acceptance:
  `the PDFium wasm package brings in the licenses of the libraries it links`.
  `bun run check:licence-headers` (`tools/check-licence-headers.mjs`) holds AGENTS.md ›
  Licenses: a source file at a path that exists in the GenOffice clone base (UPSTREAM.md;
  `cd185020b5` in this history; for an engine package, its last vendor commit) and changed
  since then starts with
  `SPDX-License-Identifier: Apache-2.0`, then `Modified by GladOffice.`; a new source file has
  an `SPDX-License-Identifier` line. Gaining only the SPDX line is no change; vendored,
  generated and fixture folders are not checked; a GenOffice file rewritten so that no
  upstream code is left needs no `Modified by GladOffice.` line and is listed in the tool's
  `REWRITTEN` with its reason; a new file that says MIT fails unless it is a template or
  names third-party code by its copyright; a new file that says any other licence fails
  unless the licence is a permissive one GladOffice can ship (BSD-2-Clause, BSD-3-Clause,
  ISC, Zlib, 0BSD) and the file names third-party code by its copyright, so a GPL, LGPL,
  AGPL, MPL or unknown header always fails (2026-12-16 notices review).
  Acceptance (`tools/tests/check-licence-headers.test.mjs`):
  `a new file with a licence GladOffice does not accept fails`,
  `a changed GenOffice file without Apache-2.0 and the notice fails`,
  `a new file needs an SPDX line; vendored code, generated output and data are not checked`,
  `the command compares with the base commit and names each problem`.
- **Distance from upstream** (decision 2026-12-24). The engine packages stay GenOffice's code
  plus a small, listed set of our own changes, so that an update is a `git merge` with few
  conflicts. UPSTREAM.md says where a change goes, how an update works and what each engine
  has changed; `bun run check:upstream` (`tools/upstream.mjs`) counts the lines changed in
  upstream's files against the engine's last vendor commit. Acceptance
  (`tools/tests/upstream.test.mjs`):
  `the check passes at the recorded distance only, and fails for an unlisted file`,
  `the lines of ours that an update took away are listed`,
  `an export of src/glad that no source uses any more fails the check`,
  `an update keeps both sides where they do not meet, and records the new commit`,
  `an update shows what upstream changed in the text that ours replaces`,
  `the first vendor commit changes no file and is an ancestor afterwards`,
  `licence headers compare an engine with its vendor commit, not with the clone base`.
- **Home-folder paths** (push-day rehearsal, 2026-12-14). No tracked text file names a
  contributor's home folder (`/home/<name>/`, `/Users/<name>/`): it names their machine and
  account, and every version of the file is published with the history. A path to work files
  outside the checkout is written relative to it (`../tmp/<job>/`) or with `~`; a record of
  an import keeps the source's URL and edition, not the downloaded file's path; a test of path
  handling uses a placeholder account (`PLACEHOLDERS` in the tool: `user`, `me`, `jane`, …),
  allowed in test files only (a `test`, `tests` or `fixtures` folder, a `*.test.*` or
  `*_tests.rs` file, a Rust source after its `#[cfg(test)]`), so a contributor whose account
  is `sam` or `tom` cannot paste a real path elsewhere; an example account in a third-party
  text quoted unchanged is allowed in that file only (`QUOTED`: a PDMX source path in the
  classical import record).
  `bun run check:home-paths` (`tools/check-home-paths.mjs`, in CI and in `test:affected` for
  every change) searches the tracked files with `git grep`. Acceptance
  (`tools/tests/check-home-paths.test.mjs`):
  `a real account name is a problem, a placeholder in a test is not`,
  `check reads tracked files in the worktree, an untracked or binary file is not read`,
  `a placeholder account passes only where tests or quoted texts use one`.

### Type checking and lint

(owner decision, 2026-11-25)

- **TypeScript 6 and 7.** The root `typescript` is 6.0.x, `~6.0.3` in every `package.json`:
  typescript-eslint, knip and svelte-check accept no TypeScript 7 yet and use it. The plain
  `tsc --noEmit` checks inside the `typecheck` scripts run on TypeScript 7, the native
  compiler, through the `@typescript/native` alias (`npm:typescript@7.0.2`, root
  `devDependencies`) that `tools/tsgo.mjs` starts: `node ../../tools/tsgo.mjs --noEmit`. The
  alias links its own `tsc` into `node_modules/.bin` next to TypeScript 6's, so no script says a
  bare `tsc`. The two `.mjs` tool checks (`tsconfig.tools.json` at the root and in
  `packages/templates`) stay on TypeScript 6 (`node node_modules/typescript/bin/tsc`):
  TypeScript 7 no longer widens `let a = null` to `any` in a JavaScript file with
  `noImplicitAny` off, and those files rely on it. Acceptance
  (`tools/tests/tsgo.test.mjs`): `typescript is 6.0.x and the native compiler is 7`,
  `every workspace asks for the TypeScript 6.0 range the root installs`,
  `no package script runs a bare tsc`.
- **svelte-check.** Plain svelte-check on TypeScript 6 is the check, locally and in CI.
  `bun run typecheck:fast` is the local opt-in (`tools/typecheck-fast.mjs`): the same
  `typecheck` scripts, each `svelte-check` run with `--tsgo-experimental-api`, about 2.5 times
  faster on a quiet machine, never in CI (its API is experimental and it needs the files inside
  the tsconfig's root: with svelte-check 4.7.6 `apps/sheets` reports three errors in
  `packages/fonts` and `packages/ui` that plain svelte-check does not, and the other 29
  workspaces agree with it); revisit it with TypeScript 7.1. Acceptance (`tools/tests/typecheck-fast.test.mjs`):
  `the fast typecheck adds the tsgo flag to svelte-check and leaves the other commands alone`.
- **Lint.** `bun run lint` is Oxlint for TypeScript and JavaScript (`.oxlintrc.json`: the
  rules ESLint's recommended and typescript-eslint's recommended sets gave, the React hooks
  rules for `.tsx`, `no-undef` for JavaScript with the browser and Node globals each script
  needs; Oxlint does not read `/* global */` comments, so such globals are listed in the config),
  then ESLint for every `.svelte` file (`eslint.config.mjs`: eslint-plugin-svelte, `@eslint/js`
  and typescript-eslint recommended rules). The Svelte files are matched by the pattern
  `**/*.svelte`, never by a list of folders, so a new folder is linted from its first file.
  Both configs ignore the same paths. Acceptance (`tools/tests/lint-config.test.mjs`):
  `lint ignores nested worktrees and still checks authored source`,
  `eslint reads svelte files in every folder and nothing else`,
  `oxlint reads typescript and javascript and leaves svelte files to eslint`,
  `oxlint and eslint ignore the same paths`.
- **Format.** Prettier stays (`.prettierrc.json`). `bun run format:check` runs it on the
  files a change touches: those changed since the merge base with `next` (`FORMAT_BASE_REF`
  names another base; CI passes the pull request's), and the working tree's. It no longer
  passes just because the work is committed. Acceptance (`tools/tests/format-changed.test.mjs`):
  `a committed unformatted file is checked against the default base`,
  `a formatted change passes, and so does an unformatted file the change does not touch`.
- **Before a merge into `next`:** `bun run lint` and `bun run format:check` pass.
- **Re-running the mechanical part.** A branch cut before this change brings `^5.9.3`, a bare
  `tsc` or unformatted code back in when it merges. `bun run fix:toolchain`
  (`tools/fix-toolchain.mjs`, idempotent) puts the TypeScript range and the `typecheck`
  scripts right again, applies Oxlint's safe fixes (`prefer-as-const`, `no-useless-escape`,
  `no-regex-spaces`) and formats the files the change touches; `bun run lint` then names what a
  person still has to fix. Acceptance (`tools/tests/fix-toolchain.test.mjs`):
  `a bare tsc moves to TypeScript 7, a tools check to the TypeScript 6 binary`,
  `a package.json gets the TypeScript 6 range and its typecheck script fixed, and again changes nothing`.

## Shortcut display

Owner requirement, 2026-11-20: every keyboard shortcut the app shows follows the user's
system, wherever it shows it: tooltips, accessible names that name keys, menu rows (the
shared MenuBar and File menus), ribbon tips (Docs, Sheets), the Keyboard shortcuts list
of every editor, command palette and command search rows, hints and notices ("press
⌘K"), onboarding and empty-state text.

- **On Apple systems** (`IS_MAC`, i18n.md): ⌘ for Ctrl, ⌥ for Alt, ⇧ for Shift and ⌃ for
  the Control key itself, the glyphs in the order macOS menus use (⌃⌥⇧⌘) and no "+"
  before the key: "⇧⌘S", "⌥⌘R", "⌃⌘F". A modifier held with a mouse action joins it with
  a hyphen: "⌥-drag", "⇧-click". **On Windows, Linux and the rest**: "Ctrl+Shift+S",
  "Alt+drag", in Ctrl, Alt, Shift order and the UI language's key names (i18n.md,
  Keyboard key names).
- **One formatter**: `platformShortcuts(text, lang)` in `@gladoffice/i18n`. Every
  translator passes its strings through it (`createI18n`, the lazy strings, the artboard's
  `t`, Docs, Sheets, Music, the AI panel …) and so does every key label code builds
  (menu rows, list rows, tips). No editor keeps its own formatter.
- **Sources write Mac notation**: English dictionaries and UI code write the glyphs in that
  order, never "Ctrl+", "Alt+", "Shift+" or "Cmd". Where a binding differs by system
  (the ribbon toggle, ⌥⌘R on a Mac and Ctrl+F1 elsewhere; the Docs list's `win` keys),
  the other systems' chord may be written Windows-style and still goes through the
  formatter. Translations follow English through the translation queue; the formatter
  does not read Windows chords on a Mac (that would add about 170 B Brotli to every first
  open).
- **Literal on purpose**: the shortcuts list's footnote "On a Mac, use ⌘ for Ctrl and ⌥
  for Alt." (`tLiteral`), `aria-keyshortcuts` values (ARIA's own key names), the CLI's
  terminal help, and the style site, which has no system detection and names both.
- **Display and binding agree**: where a label shows ⌘, the handler takes `metaKey` on
  Apple systems; a ⌃ label is bound to `ctrlKey`.
- Acceptance: (`packages/i18n/tests/i18n.test.ts`) `the shortcut formatter writes the Mac,
Windows and Linux forms`; (`tools/tests/check-shortcut-notation.test.mjs`) `UI code and
English strings write shortcuts in Mac notation`, `the shortcut scan reports Windows
chords, Cmd and glyphs out of order`; each editor's `… shows Mac keys on a Mac` test
  (one tooltip and one row of its Keyboard shortcuts list).

## Long actions

Every editor follows shell.md, Long actions give immediate, visible progress (owner
decision, 2026-11-12): feedback at once, above anything that covers the editor, progress
that names the running action and its step, a second request joins, closing never
cancels silently. The File-menu audit checks each editor's slow commands (exports, Save
As, conversions, Print) against it. Browser tests of this rule assert the order of
events, not wall time: they slow the work with CDP CPU throttling (Chromium), check that
the busy or progress element is visible about a second after the click at most, before
the result, and that it stays visible until the download, the written file or the
shell's "Your file is ready" dialog. No test asserts a 100 ms bound; the shared machine
runs at a load of about 40.

**Saves and opens off the page** (owner decision, 2026-11-29; the second stages of the
worker audit). Four file operations that held the page's thread for seconds on a large
file run in a module Worker over `@gladoffice/platform/timed-worker` with no time limit
(only its load allowance); the page posts the request and takes the answer, and does no
parsing, hashing, zipping or base64 of its own:

- **`.glad` write** (`writeGlad`, `@gladoffice/artboard/export/glad-package`; Design,
  Slides, Web, Video and every kind saved as `.glad`: the save, the recovery copy, a copy
  opened as a new document): the page sends a plain copy of the document (no state
  proxies; an unknown element's kept JSON travels as data, never lost), the worker
  decodes, hashes and packs the media and deflates the JSON, and the bytes come back
  transferred. A document's media cache (design.md, Media) lives in the worker, one per
  page-side cache; a fresh worker starts with an empty one, which only costs time.
- **`.glad` read** (`readGlad`, same module; the open, file thumbnails, My templates, the
  export kind check): the bytes are copied in, the document and the reader's notes come
  back. A read with a `prepare` hook (the CLI) runs inline.
- **The PowerPoint import** (`importPptxOffThread`, `@gladoffice/pptx-artboard`; Slides and
  Design open a `.pptx`): the parse, the conversion, the embedded fonts' decode and the
  TIFF pictures (OffscreenCanvas) run in the worker, and the page loads its own importer only
  when none can run (`packages/pptx-artboard/tests/open-load.test.ts`); its progress drives "Opening slide n of
  count…" as before. A picture the worker cannot draw (a metafile, whose converter needs the
  page's canvas) is drawn on the page once the deck is back, as before.
- **The Docs save build** (`buildDocxOffThread`, apps/docs; Save, Save As `.docx`, the
  recovery copy): the page takes the editor's JSON and the save plan, as before; the
  engine's `saveDocx`, the 3D-model pass, the Office repair and the document Info run in
  the worker. The parsed document is sent once per document and worker and kept there for
  the next saves; a worker that lost it (restarted) asks for it again. The worker runs one
  build at a time, and the shell's save waits for the recovery copy being captured
  (`RecoveryQueue.pause`), so on the 19.8 MB file a Save pressed 6 s after typing waited for
  the whole recovery build first (12.1 s against 4.2 s on build 10, at load 6; 2026-12-13).
  Now a pause that has a copy to wait for first sends the editor `stop-recovery-copy`
  (`EditorHandle.stopRecoveryCopy`); Docs aborts that copy's build (the worker is
  terminated and the Save sends the document again). The stopped copy ends as cancelled,
  with no notice; the next one (after an edit, or the shell's 15 s round while the tab is
  unsaved) is made as usual. The page's part of the save (`renderer/doc-bytes.ts`) is in
  the `docs-text` chunk, fetched while idle after the open, out of Docs' first open; only
  the stop itself (`renderer/recovery-stop.ts`) is in it. What the page still
  does is kept short (2026-11-29, perf/docs-save-offpage; profiled on a built preview):
  - the save plan (`pmDocToSavePlanInSteps`, the same plan as `pmDocToSavePlan`) gives the
    page back between top-level blocks once 12 ms have passed, so a large document's plan
    is several short tasks, not one (the editor's JSON stays on the page: for a 19.8 MB file
    it is 55 MB, mostly picture data URLs and the tables' original rows, so copying it to
    the worker would cost more than the plan);
  - an edited chart's own part and embedded workbook are patched in the worker (one helper,
    `chartPartPatches` in `@gladoffice/docs-core/chart-part-patches`, for the app and the
    CLI), so the page no longer unzips the original file for them;
  - the opened file's font embedding (its setting and embedded faces) is read in the worker
    from the parsed document's original bytes and comes back with the bytes; when the
    setting in force embeds nothing and the file embedded nothing, the page does no font
    pass at all (no unzip, no font code loaded). Only an embedding save runs the font pass
    on the page, as before (the desktop app's font reader is a page API);
  - ink strokes are drawn on the page (a canvas), after a yield, and the worker places
    them by the plan's block map, as before;
  - a save that keeps the file's name, id and hash leaves the document state as it is, so
    the pagination is not mounted again after the save (it was the longest task after the
    download: 0.2–0.3 s on a quiet machine, 0.7 s at a 4× CPU slowdown). A save that
    renames the file (Save As, a first save) updates it, as before, so a FILENAME field
    shows the new name.
- **The shell's part of a Save** (apps/web and `@gladoffice/platform`, every editor;
  2026-11-29, perf/shell-save-offpage, profiled on a built preview with the same 19.8 MB
  file). Chromium's `crypto.subtle.digest` holds the calling thread for its whole input
  (about 0.13 s for 20 MB on the shared machine), and every copy of the file's bytes costs
  about half that, so:
  - a file's SHA-256 (`contentDigest`, `@gladoffice/platform/content-digest`: a version's
    digest, the opened file's, a Docs save's capture, Sheets' workbook identity) of 1 MiB or
    more is taken in a worker. The page copies the bytes there in 1 MiB slices, moved, not
    cloned, and yields once 8 ms have passed, so no copy is one long task. A smaller input, a
    page with no Worker, and a call made inside a worker (Sheets' engine) hash on their own
    thread; the digest is the same. When the worker fails, the page hashes its own bytes, so a
    save never fails for it (`contentDigest hashes a large file here when the worker cannot
load`). The shell loads it on first use (the image editor's
    first open had no room for it), and it is a small chunk of its own in Docs' and Sheets'
    first opens; its worker part loads on use, with the timed worker;
  - byte compares (`sameBytes`, `@gladoffice/platform/same-bytes`: a recovery copy against
    the saved file and the tab's own copy, Docs' clean-file check, PDF's save receipt) answer
    at once for the same array or a different length and otherwise compare four bytes a
    step, with the same answer as a byte loop. A recovery copy is still compared by its
    content inside the transaction that removes it (Recovery copies);
  - the `saved` message after a Save does not send the bytes back to the editor that captured
    them: it names the capture (`capture`, the `serialize` request id), and the editor's host
    (the island runtime, or the shell page for an editor mounted there) gives the editor the
    saved file with its own captured array. The editor gets the same file as before. A file
    the editor did not capture (an outside AI tool's save, a linked tab's) still carries its
    bytes. The message no longer carries the platform's save result, which no editor read
    (it held a second copy of the bytes);
  - Docs keeps a capture's digest with its bytes, so the saved file it gets back, the same
    array, is not hashed again; the platform's save returns its own snapshot instead of one
    more copy.

  The parsed document still goes to the Docs save worker as a structured clone: the page
  keeps using it (its original bytes too), so a move would need a copy of its own first,
  which costs what the clone costs.

  **A stored copy is not copied once more** (2026-12-24, `packages/platform/src/platform.ts`): a
  copy of half an hour of sound (345 MB) holds the page for about 0.4 s. Bytes just read from disk
  and IndexedDB's own clone belong to nobody else, so opening, reading a stored or recovery copy
  and exporting hand them on, and a save makes one snapshot at most. IndexedDB's own clone
  held the page for about 1 s at that size to store and 0.7 s to read, so more than 4 MiB of bytes
  is stored and read in parts of 4 MiB, each in its own task (`packages/platform/src/storage.ts`):
  the value holds `{ parts: length }` in place of its bytes, and the parts lie in the `settings`
  store under the array keys `[0, store, key, offset]`, which no list of keys or values shows. All
  of it is one transaction, so a page closed half-way keeps the older copy whole. Values stored
  before are read as they are, and the database's version is the same.
  A tab of a version before parts (dev.4) may still be open. It takes every key of `files` for a
  file and every value of `autosaves` for a whole file, and one it cannot read fails its whole
  list; so the value of a recovery copy in parts lies in `settings` too, under `[key]`. That tab
  lists a file in parts and says that it cannot be read when opened or renamed; it does not see a
  recovery copy in parts. What it stores itself is whole, and counts as the newer one here. The
  parts of a file it removes or stores whole are swept once after each start, in idle time and in
  one transaction (`sweep`); a recovery copy whose value in `settings` is still there stays, as
  nothing tells that such a tab removed it.
  Reading goes by each part's own length, so the size may change.
  Storing copies each part, so a save and a recovery copy of more than 4 MiB make no snapshot
  either: whoever hands such a file over leaves its bytes unchanged (an editor's capture is a new
  array or the opened file's own), and a buffer given away meanwhile stores nothing. A stored
  recovery copy is compared with the saved file part by part too. For 350 MB the snapshot held
  the page for 0.3 to 0.5 s and the comparison for 0.2 to 0.4 s; a part takes 30 to 50 ms on a
  busy machine, below the 100 ms that a task may take here.
  Acceptance: `stores and reads a large file in parts, one short task each, as one value`, `reads
a file stored in parts of another size`, `a tab from before parts lists what it can read, and the
copy it stores is the newer one`, `the parts of a file an older tab removed or stored whole are
swept, and no others`, `a removed file leaves the recovery copy in parts of the same
document`, `a large file whose buffer is given away while it is
stored is not stored`, `a large recovery copy is compared part by part, and only an equal one is
removed` (`packages/platform/tests/storage.test.ts`), `a file over 4 MiB is stored in parts and opens
whole after a restart` (`e2e/web/recent-files.spec.ts`), `opens and reads a file without one more copy of
its bytes`, `a save makes one snapshot of the bytes`, `a file over 4 MiB is saved and
kept for recovery without a copy of its bytes` (`packages/platform/tests/platform.test.ts`).

- **Opening a package folder** (`setFolderWork`, `@gladoffice/platform/package-formats`;
  `apps/web/src/folder-work.ts`; every format's folder form, and a folder looked at again as its
  tab or recent file opens): the page reads the files, the worker says which the package owns (it
  asks the page for the text it reads, over a port), packs them into the ZIP form and compares two
  packages. Longest time the page was held in Chromium on a busy machine, before and after
  (2026-12-25): the open of a 0.7 MB workbook of 14 entries 0.9 to 1.2 s and 19 ms, of an 18 MB
  document of 706 entries 0.3 to 0.5 s and 14 to 79 ms, of an 11 MB design 0.3 to 0.4 s and 8 ms;
  the compare 0.2 to 0.7 s and 9 to 180 ms (the copy of both packages to the worker). The files' bytes are moved to the worker, so when it cannot
  load the folder is read again and packed on the page; a listing that fails is made again on the
  page, whose error has its own class; a compare whose worker fails is made on the page. A listing
  is whole or it failed: the first read that fails ends it, in the worker and on the page
  alike, and nothing half read is opened or replaces the stored copy.
  Acceptance: `a manifest that comes late never opens a folder half read, nor replaces its copy
so`, `a Save after an open that fell back to the copy removes no file on disk`
  (`apps/web/tests/folder-late.test.ts`), `a manifest that cannot be read once is no manifest that
names nothing` (`packages/platform/tests/package-entries.test.ts`), `a folder whose manifest
cannot be read once is listed whole`, `a file that cannot be read ends the listing on the page too, once the worker failed
to load`, `a file that cannot be read stops no other folder in the worker`
  (`apps/web/tests/folder-work.test.ts`), `two packages are compared on the page when the worker
crashes on them` (`packages/platform/tests/platform-folders.test.ts`), `a folder is listed, packed and compared in the worker with the answers of the page`,
  `a file that cannot be read ends the listing instead of waiting for it`, `a folder is listed on
the page when the worker cannot load, and its entries are asked for again`
  (`apps/web/tests/folder-work.test.ts`), `a folder whose worker fails is read again and packed on
the page` (`packages/platform/tests/platform-folders.test.ts`).
- **Saving into a package folder** (the same worker; `writeFolderHandle`): the worker unpacks the
  bytes to save, compares the folder on disk with what the tab last read or wrote (packages of the
  same bytes are found equal on the page, without a copy), and makes the format's two checks: what
  the previous package owns, and why the reader would refuse the folder as the save leaves it. Only
  then does the page write, file by file, so a worker that fails has written nothing, and each part
  it fails is done on the page. The bytes are unpacked before the look at the disk (shell.md, A
  file changed on disk), but the format's checks come between that look and the first write, and
  they wait for any other folder's job in the one worker: a change on disk in that time is not
  noticed. A worker whose script neither loads nor fails holds each job for the 60 s load allowance
  before the page does it. An audio project is unpacked on the
  page: its sounds are views of the bytes. Longest time the page was held in one Save in Chromium on
  a busy machine, before and after (2026-12-25, a folder in memory): a design of 400 pictures, 80 MB,
  0.28 to 0.45 s and 0.10 to 0.18 s; a document of 1,106 entries with 420 pictures, 98 MB, 0.8 to
  0.9 s and 0.07 to 0.14 s; a 0.7 MB workbook 1.2 to 1.5 s and 0.02 s. Acceptance: `a folder Save is
unpacked, compared and checked in the worker, and writes what the page writes`, `an unchanged folder
is not copied to the worker to be compared`, `a folder changed on disk while the worker unpacks a
Save is not written over`, `a folder the worker finds the reader would refuse is left as it was`, `a
check in the worker that cannot read a file gives the reason the page gives`
  (`apps/web/tests/folder-work.test.ts`).

The work is the same code the page ran: the same bytes, the same document, the same
errors. A worker's error comes back with its name and message, so the user sees the same
message as before ("Not a valid .glad design file: …", the import's and the save's own
failures); cancelling an import terminates its worker. The document an open builds is a
new object, as before, so undo history starts the same way. Where there is no Worker (the
CLI, Node tests, a worker that fails to load) the same function runs inline; a call whose
buffers were moved to a worker that did not load is refused instead, and its caller, who has
the input, runs it (`a call whose buffers went with a worker that never loaded is refused,
not run inline`, `packages/platform/tests/timed-worker.test.ts`). When the inline run fails too,
as with the connection gone, the next call tries a worker again (`asks for a worker again when
neither it nor the inline copy could run, as with the connection gone`, the same file). A `.glad`
read under 2 MiB runs on the page: the worker's start would cost more than the read. A
`.pptx` of any size goes to the worker (a 65 KB deck in a built preview: wall time about
even, main-thread time 1.7–2.0 s inline, 1.0 s with the worker). The editor starts the
PowerPoint import worker as soon as it has the file, so the worker loads while the editor
boots. For a `.glad` file, the editor's entry starts the worker through a module that only
creates it. The worker loads while the editor boots, with the `.glad` codec and package
code kept out of the entry. Measured with `node tools/measure-main-thread-ops.mjs`
(Chromium, the development server; the inline path and the worker path of each operation
on the same file, the page's long tasks summed).

Acceptance tests

- `writeGlad in a worker writes the bytes the page wrote`, `readGlad in a worker keeps unknown
elements and the notes`, `a worker error keeps its message`, `writeGlad on the page only
posts to the worker`, `readGlad on the page only posts to the worker`, `a .glad file under
2 MiB is read on the page`, `warmGladWorker starts the .glad worker the next read or write uses`,
  `a .glad worker that fails during warm-up is replaced on the next read`
  (`packages/artboard/src/export/glad-off-thread.test.ts`).
- `the PowerPoint import in a worker gives the page's deck`, `the PowerPoint import on the
page only posts to the worker` (a small real deck, whose source bytes stay intact on
  the page), `without a worker the import runs on the page, with progress and cancel`, `warmPptxImport
starts the worker the next import uses` (`packages/pptx-artboard/tests/import-off-thread.test.ts`).
- `a warmed timed worker loads before its first call`, `a failed warm-up lets the first call
start its own worker`, `a worker that loaded before the timed worker took it runs calls at once`
  (`packages/platform/tests/timed-worker.test.ts`).
- `mountEditor warms the file's worker while the editor boots`
  (`packages/artboard/src/island.test.ts`).
- `the Docs save build in a worker writes the page's bytes`, `the parsed document goes to the
save worker once`, `the Docs save build on the page only posts to the worker`, `the save
worker patches an edited chart's part and workbook`, `a save stops the recovery copy being
built`, `a recovery copy stopped before it posts never reaches the worker`, `the save worker
reads the opened file's font embedding`, `a save that embeds no fonts runs no font pass on
the page` (`apps/docs/tests/docx-build-off-thread.test.ts`).
- `a Save stops the recovery copy being captured` (`apps/docs/tests/document-runtime.test.ts`),
  `a save waiting for a recovery copy asks the editor to stop it`
  (`apps/web/tests/recovery.test.ts`).
- `the save plan in steps equals the plan in one go`, `the save plan in steps gives the page
back between blocks` (`packages/docs-core/tests/save-plan-steps.test.ts`).
- `chartPartPatches patches the chart part and its workbook`
  (`packages/docs-core/tests/chart-part-patches.test.ts`).
- `a save that keeps the file's name leaves the document state as it is`, `a save that
renames the file updates the document state` (`apps/docs/tests/document-runtime.test.ts`).
- `contentDigest gives the SHA-256 of the bytes, on the page and in a worker`,
  `contentDigest moves a large file to the worker in slices`
  (`packages/platform/tests/content-digest.test.ts`).
- `sameBytes gives a byte loop's answer` (`packages/platform/tests/same-bytes.test.ts`).
- `a Save's saved message names the capture instead of sending its bytes`, `an editor in the
shell page gets its own captured bytes with the saved file`, `an outside tool's save still
sends its bytes` (`apps/web/tests/workspace-saving.test.ts`).
- `the island gives the editor its own captured bytes with the saved file`, `a saved message
for a capture the island no longer keeps reaches no editor`
  (`apps/web/tests/editor-runtime-saved.test.ts`).

## Web platform

Native browser features over hand-written ones, from the Modern Web Guidance scan of
2026-11-12 (report `../tmp/mwg-scan/REPORT.md`, not in git).

- **Modal dialogs** are `<dialog>` elements opened with `showModal()`: Tab stays inside, the
  page behind is inert, and Escape arrives as the dialog's `cancel` event (no window key
  listeners). The Docs and Sheets shells also close on the Escape keydown itself (unless
  it is cancelled or part of an IME composition) and cancel it, so the browser fires no
  second `cancel`: in a search field that has text Chromium clears the field and fires no
  `cancel`, and the dialog must still close (2026-11-13). Only the dialog's own `cancel`
  closes it: a cancelled file chooser inside sends one too, which bubbles (`cancelling a file
chooser inside keeps the dialog open`, `packages/ui/tests/modal.test.ts`). A press on the backdrop (the dialog itself, outside its box) closes it; one
  on its padding does not. It focuses its first control and gives focus back on close. A
  choice asked from inside a modal (the artboard's `choiceDialog`, e.g. the font warning
  of Export and Print) is a modal `<dialog>` of its own, so it opens above; a toast is a
  manual popover, so it shows over a modal (the shared toast, shell.md › One editor toast).
  The artboard's `Modal.svelte` and
  `ChoiceDialog.svelte`, the PDF editor's dialog frame (`Modal.svelte`, through the `modal`
  action since 2026-11-20, like its XFA warning and CJK region dialogs: Tab wraps, the
  Escape keydown closes, the `[data-autofocus]` control takes the first focus, else the
  first control after the close button), the Docs dialog shell
  (`apps/docs/src/web-svelte/Dialog.svelte`, about 30 dialogs; a press on the backdrop
  closes, a dialog's own control may take the first focus) and the Sheets one
  (`apps/sheets/src/chrome/dialogs/Dialog.svelte`, through the `modal` action: the
  `[data-autofocus]` control takes the first focus; a click on the backdrop cancels unless
  the dialog says otherwise) do this. The browser keeps Tab inside a modal dialog only
  within its own document, so in an editor's frame (Docs, Sheets; Slides and Design run
  in one too, so the artboard's `Modal.svelte` and its choice dialog also do this) Tab at
  the first or last control wraps by hand (`wrapTab`, `@gladoffice/ui/dialog-tab`)
  instead of leaving the frame. Safari with its default settings tabs only between text
  fields, so Tab from the last one leaves the frame before the buttons: a focus that leaves
  the dialog during a Tab comes back to its other end. Without user activation Chromium closes a dialog on Escape with no
  `cancel` event, so the shells also hear its `close` event. Moving an open modal dialog
  in the page takes it out of the top layer, so Docs' Paste Special, which is moved out of
  the ribbon after it opens, is made modal again where it lands. A list or palette open
  inside a dialog takes Escape first and cancels it (`preventDefault`), so the dialog
  stays open. The Docs shell decides before `close()` whether the opener gets focus back:
  Svelte has already taken the dialog off the page when its cleanup runs, and WebKit's
  `close()` of it then hands focus to the element focused before `showModal()`
  (2026-11-12). Acceptance: `the
artboard modal is a native modal dialog, so Tab stays inside and the page behind is
inert`, `the artboard modal closes on Escape (cancel), the close button and a backdrop
press, not on its padding`, `a choice dialog is a native modal dialog, so it opens above
an artboard modal and takes the input`, `a toast shows in the top layer, so it stays
visible over an artboard modal`, `a Docs dialog is a native modal dialog that closes on
cancel and a backdrop press, not on its padding`, `Escape in a search field that has text
closes the dialog`, `closing returns focus to the opener
even when close() moves it back to the element focused before`
  (`apps/docs/tests/modal-dialog.test.ts`),
  `Tab wraps at the edges of a modal dialog in an editor frame instead of leaving the
frame`, `Tab that leaves a dialog from a text field before its buttons comes back to its
other end` (`packages/ui/tests/dialog-tab.test.ts`; on macOS WebKit `Docs phone list and
formatting dialogs keep every field and action reachable`), `an artboard modal keeps Tab inside the
editor frame` (`e2e/web/artboard-modal-frame.spec.ts`), `Sheets dialogs are native modal dialogs:
Escape (cancel) closes and focus returns to the opener`, `Escape in a search field that has
text closes the dialog`, `a click on the Sheets backdrop cancels; one on the card or its padding does
not` (`apps/sheets/tests/modal-dialog.test.ts`), `a PDF dialog keeps Tab inside, closes on
Escape and gives focus back to its opener`, `a PDF dialog's data-autofocus control takes the
first focus` (`apps/pdf/tests/app/svelte-modal.test.ts`).
- **One modal action** does all of the above for the dialogs the editors open on use: `modal`
  in `@gladoffice/ui/modal` (from the Sheets one, reuse audit 2026-11-15), with `onBackdrop`
  for the backdrop press. It listens for keys after the dialog's controls, Svelte's delegated
  handlers included, so a picker inside closes on Escape alone; it keeps Escape and Tab
  from the editor's shortcuts; the first focus is a control the dialog focused itself, else
  `[data-autofocus]`, else the first control that is not a `[data-close]` button; the opener
  gets the focus back unless the user moved it elsewhere, through `refocus` when the shell
  gives one (Docs: the editor's own focus, which keeps its selection;
  docs-word-fidelity.md 4). The Docs and Sheets dialog shells
  and the artboard `Modal.svelte` use it. The PDF editor's `Modal.svelte`, XFA warning and
  CJK region dialogs and the artboard choice dialog keep their own code: they are in their
  editors' first open, where the action would add a request and bytes (2026-11-16); the PDF
  modal focuses its first control, its close button (`PDF modal focuses its first control
and returns focus to the launcher on close`). The shell's own dialogs (`apps/web`, always
  mounted and closed through `close()`), the image editor's batch dialog and the music
  library (their own chunks), Docs' image viewer (its own keys) and Paste Special (moved
  after it opens) and the PDF busy overlay (reopens itself) keep their own too. Acceptance
  (`packages/ui/tests/modal.test.ts`): `opens modal and focuses its first control, not the
close button`, `Escape closes it once, also from a search field with text; not while
composing or handled`, `gives the focus back to the opener on close, unless the user moved
it elsewhere`, `gives the focus back through refocus when given (an editor's own focus keeps
its selection)`.
- **Anchored lists fall back to a plain position**: the shared dropdown list
  (`.gs-dd-pop`, `packages/ui/src/dropdown.css`) and the Sheets ribbon lists and colour
  panels (`.menu-select-drop`, `.sheets-color-pop`, `apps/sheets/src/renderer/styles.css`)
  are placed by CSS anchor positioning only inside `@supports (top: anchor(bottom))`. A
  browser without it opens them absolutely positioned under their trigger's left edge
  (they may be clipped by a scrolling parent there, but never land on top of the trigger).
  Acceptance: `anchor-positioned lists are gated by @supports and fall back to a plain
position` (`packages/ui/tests/dropdown-css.test.ts`).
- **Music popovers** (Transpose and the chord editor, `apps/music/src/Transpose.svelte`,
  `ChordEditor.svelte`) are `popover="auto"`, shown with `showPopover()` and placed by
  `fitOverlay`: Escape and a press outside close them (light dismiss), and closing is
  heard through the `toggle` event. A press outside that lands on another control keeps
  the focus there; otherwise the chord editor gives it back to the score. Acceptance:
  `music popovers are auto popovers that close through their toggle event`
  (`apps/music/tests/ui2.test.ts`).
- **Enter during IME composition** belongs to the input method: a key with `isComposing`
  or `keyCode` 229 (Safari, older Chromium; `isComposing` in `@gladoffice/ui/composing`) never
  commits, submits or cancels: a rename field, a find bar, a comment box, a dialog's text field
  and a popover's Escape all ask that helper, and `bun run check:composing`
  (`tools/check-composing.mjs`, in CI) refuses `event.isComposing` or key code 229 anywhere else
  in `apps/` and `packages/`. Number and password fields need no guard. Sheets'
  shape text (`shapeTextKeyAction`, `apps/sheets/src/renderer/workbook-visuals/install.tsx`) follows
  it. Acceptance: `Enter during IME composition picks the candidate and does not commit the
shape text` (`apps/sheets/tests/shape-text-ime.test.ts`), `Enter while composing in a
sheet's text box keeps editing; a plain Enter commits` (`e2e/web/sheets-shape-text-ime.spec.ts`),
  `a key of an input method is one that composes, or Safari’s commit key with code 229`
  (`packages/ui/tests/composing.test.ts`), `keys of an input method neither finish nor cancel a
tab rename; Enter does` (`apps/web/tests/components/tab-keys.test.ts`), `Sheets Ask AI keeps the
instruction while an input method commits it, and sends it on Enter`
  (`apps/sheets/tests/ai-mark-failure.test.ts`), `a read of the event's own composition state is
refused` (`tools/tests/check-composing.test.mjs`). The AI panel's Escape (it stops a run) and the
  rename fields of Audio's labels, the image editor's layers, the 3D outliner and Music's title
  ask it too, and since 2027-01-01 the font picker's search, Subtitles' text and find bar
  (`Escape that cancels an input method's conversion stays in the cue's text and the find bar`,
  `apps/subtitles/tests/editor.test.ts`), the Annotate bar, the Edit image window, a gallery
  filter's search and the 3D name field.
- **Shortcut letters** follow the keyboard layout: a key handler asks `letterKey`
  (`@gladoffice/ui/letter-key`), never `event.code` alone (AZERTY's A is on the `KeyQ` place) nor
  `event.key` alone (a Russian S types `ы`). A Latin letter is itself, so AZERTY and Dvorak
  keep their own places; accented letters and the marks `, . ; : ' " ? ! < >`, which those
  layouts have among the letters, are never a letter. A key that types another script (Russian, Greek, Arabic, Hebrew), and
  one macOS turns into a sign with Option, is the letter of its place. The shell, Docs, Design,
  Slides, SVG, Music, Audio, 3D, the image editor, the PDF editor (its H and V too) and the video
  timeline's S read their letters through it; so do the canvas clipboard keys of Safari, the 3D
  space's W, E and R, SVG's code pane and the letters of Music's new-song card. The slide show's
  letters (N, P, S, H and the audience window's F) do not yet. A key an input
  method converts with (`Process`, or any key while it composes) is no letter, so it opens, saves
  and prints nothing. Docs matches its other shortcuts the same way (`shortcutCode`,
  `@gladoffice/docs-core/commands`): `+ = - / [ ]` by the sign the layout types (German has `-` on
  the US slash key and `+` on the bracket's), the digits it uses and all other keys by their place,
  and a place that types a letter is never a sign (Dvorak's V is on the full stop); a comma or full
  stop on a letter's place, as on Dvorak's W and E, is that sign. On a Hebrew
  layout the W place, and on a Greek one the Q place, type punctuation, so those two have no
  letter there. Acceptance: `a shortcut letter is the one the layout types, on AZERTY and Dvorak
too`, `a layout without Latin letters, and Option on macOS, give the letter by its place`, `a key
an input method converts with is no letter` (`packages/ui/tests/letter-key.test.ts`), `Ctrl+S, Ctrl+O and
Ctrl+P work on a layout without Latin letters, by the letter on Dvorak`, `Ctrl+O, P and S of an
input method that converts leave the shell alone` (`apps/web/tests/shell-keys.test.ts`), `a Docs
shortcut is the letter or the sign the layout types, else the place of the key`
  (`packages/docs-core/tests/commands.test.ts`), `Docs %s is not the shortcut of its US key` and `Docs letter keys
follow the layout: AZERTY Ctrl+A and Dvorak Ctrl+; keep the paragraph formatting`
  (`apps/docs/tests/coverage-a1-shortcuts.test.ts`), `a Russian layout selects all, cuts, undoes
and saves by the place of the key` (`packages/artboard/src/components/shortcuts-keys.test.ts`),
  `Ctrl+C, X and V on a layout without Latin letters move the focus by the place of the key`
  (`packages/ui/tests/clipboard-target.test.ts`), `undo in the pane on a Russian layout never
reaches the drawing` (`apps/svg/src/components/CodePane/CodePane.test.ts`),
  `Docs keeps the paragraph formatting on AZERTY Ctrl+A, and Ctrl+S saves on a Russian layout`
  (`e2e/web/shortcut-letters.spec.ts`).
- **Form errors** are announced and named: a field is `aria-invalid` only while its error
  is visible (an empty field that is merely incomplete shows none), and then
  `aria-describedby` points at the error text (`role="alert"`), as in the PDF editor's
  page tools. The artboard's Print page range, Docs' Print range, page-number start and
  Find/Go To fields follow it. Acceptance: `the page range is marked invalid only while its
error shows, and the field names that error`
  (`packages/artboard/src/components/print/PrintDialog.test.ts`), `Docs Svelte print names
the error of a custom range once something is typed`, `Docs page-number format names the
error of an invalid start, and only while it shows`, `Docs Svelte Find refreshes options,
validates patterns and navigates capped results`, `Docs Svelte Find routes every Go To
target and relative movement` (`apps/docs/tests`).
- **Smooth scrolling respects reduced motion**: an element is scrolled into view smoothly
  through `scrollIntoViewGently` (`@gladoffice/ui/scroll-into-view`), never with its own
  `behavior: 'smooth'`; it jumps instead when the reader asks for reduced motion
  (`prefers-reduced-motion: reduce`). Acceptance: `a smooth scroll into view jumps instead when the reader asks for
reduced motion` (`packages/ui/tests/scroll-into-view.test.ts`).
- **Docs ribbon menus without anchor positioning**: the Docs ribbon menus and palettes
  (`.layout-menu`, `.spacing-menu`, `.docs-color-pop` and the other ribbon panels in
  `apps/docs/src/renderer/styles.css`) are anchored under their trigger only inside
  `@supports (top: anchor(bottom))`. Outside it they stay `position: fixed`, and the ribbon
  layout places every open menu (`data-rb-panel`) under its trigger and inside the window by
  script (`positionPanels`, `apps/docs/src/web-svelte/ribbon-layout.svelte.ts`), as it does
  in a folded group; the colour palette is such a panel itself. A panel's trigger is the first
  button or input beside it and never one inside it, so a palette in a Page or Table menu's
  `display: contents` panel opens under that menu's trigger. Acceptance: `the Docs ribbon
menus use anchor positioning only inside @supports and stay fixed outside it`, `the ribbon
colour palette is itself a ribbon panel, so the ribbon layout places it`
  (`apps/docs/tests/ribbon-anchor-css.test.ts`), `a palette in a Page ribbon menu anchors to
the menu's trigger button`, `a palette in a Table ribbon menu anchors to the menu's trigger
button` (`apps/docs/tests/ribbon-palette-anchor.test.ts`), `Docs ribbon menus open under their
trigger without anchor positioning`, `Docs ribbon palettes in Page and Table menus open under
their trigger and close on Escape` (`e2e/web/docs-ribbon-menus.spec.ts`).
- **Long tasks yield** between chunks (a page, a batch of rows, a frame) with `yieldToMain`
  (`@gladoffice/platform/yield-to-main`): `scheduler.yield()` where the browser has it, else
  a `MessageChannel` task, which a hidden tab does not hold back as it does timers. Waits that must let a message from a worker or the shell in first (the
  music render worker, the PDF page tools' checkpoint) and waits for an encoder queue or an
  asynchronous commit keep their own timer. Acceptance: `yieldToMain uses scheduler.yield
where the browser has it`, `yieldToMain falls back to a new task without scheduler.yield`
  (`packages/platform/tests/yield-to-main.test.ts`). Long computing of our own is a generator
  that yields between small steps: `inSlices` (`@gladoffice/platform/slices`) runs it on a page
  in 12 ms slices, each a task of its own, and `atOnce` where nothing waits (the CLI, a
  worker). Users: the first template search, the SVG import, 7z, zip, WOFF2 and calendars in the viewers, the WAV reader,
  the audio mix and the first waveform, the password hash of encrypted Word files, the pages of
  an HTML export, a sheet's CSV, TSV and JSON (spreadsheet.md). The last step of a design's
  export is one long call, so it runs in the `.glad` worker, or on the page where there is none: the zip of an HTML, Astro or SVG export
  and the Office repair of a PowerPoint file (`packages/artboard/src/export/glad-package.ts`);
  a PowerPoint export yields after each slide. Acceptance: `an export's zip and the Office
repair run in the .glad worker, byte for byte as on the page`, `an export whose worker stops is
refused, one whose worker cannot load is made on the page`
  (`packages/artboard/src/export/glad-off-thread.test.ts`), `an HTML export leaves the page
free between its pages` (`packages/artboard/src/export/html/bundle-slices.test.ts`), `a
PowerPoint export yields after each slide` (`packages/pptx-artboard/tests/export-yields.test.ts`). Acceptance: `inSlices lets other tasks run
between slices and returns the result`, `inSlices stops at the next slice once aborted, and the steps clean up`
  (`packages/platform/tests/slices.test.ts`).
- **Feedback paints before heavy work.** A long action sets its busy state or progress,
  then awaits `nextPaint()` (same module: a task after the next animation frame, or 100 ms
  where no frame comes), then starts the work; set in the same task as the work, nothing
  paints until the work ends (shell.md, Long actions). Acceptance: `nextPaint resolves in a
task after the next animation frame`, `nextPaint falls back to a timer where no frame comes
(hidden page)`.
- **Progress bars** are `<progress>` elements styled with theme tokens (the editor
  download bar in the shell's loading screen, the artboard's video export), not `div`s with
  `role="progressbar"`. Acceptance (E2E): `a slow first open shows a download bar that
advances and is gone at mount` (`e2e/web/editor-download.spec.ts`), `Cancel stops a video
export and saves nothing` (`e2e/web/video-export.spec.ts`).

- **Trusted Types** are enforced, on the web and in the desktop app (architecture.md, Build and
  hosting › Trusted Types). Every HTML sink in our code, Svelte's `{@html}` included, takes
  its value through `trustedHtml` and every script URL through `trustedScriptUrl`
  (`@gladoffice/platform/trusted-types`, the one policy `svelte-html`). That policy passes
  HTML through, so it is not sanitising: text from documents, the AI or the clipboard is
  escaped or sanitised before it reaches it. A new sink without the helper throws in the
  browser when it gets markup, shows in a collected run
  (`GLADOFFICE_TT_REPORT`, `tools/tt-report-summary.mjs`) and fails a source scan.
  Acceptance: `every HTML sink in our code goes through the svelte-html policy`, `every HTML
sink goes through the one svelte-html policy, created once`, `script URLs pass only from the
page origin or blob:`, `enforces Trusted Types with the named policies on every page`, `text and colours from the document cannot add markup to the chart
SVG`.
- **Base64 and data URLs have one helper.** Bytes become base64 with `toBase64` and back with
  `fromBase64`, bytes become a `data:` URL with `bytesToDataUrl`, and a blob or file becomes
  one with `blobToDataUrl` (`@gladoffice/platform/base64`; the browser's `FileReader`, which
  rejects with the reader's error). Callers that must not fail keep their own fallback
  around it (a dropped or pasted picture that cannot be read is skipped). These run on every
  `.glad` open and save, `.pptx` import and picture insert, so they are linear and cheap
  (2026-11-24): the engine's own `Uint8Array.fromBase64` and `toBase64` where it has them,
  otherwise one preallocated array filled in a plain loop (no callback per byte); `blobOf`
  decodes a base64 `data:` URL the same way, and a percent-encoded one as the UTF-8 text it
  is. Acceptance: `bytesToDataUrl writes the type and the base64 of the bytes`, `blobToDataUrl
resolves with the reader's data URL`, `blobToDataUrl rejects with the reader's error`,
  `uses the engine's own base64 methods where it has them`, `decodes like Node without them,
and refuses text that is not base64`, `blobOf reads base64 and percent-encoded data URLs
byte for byte` (`packages/platform/tests/base64.test.ts`).
- **Markup escaping has one helper.** Text written into HTML, SVG or XML, as element content
  or as a quoted attribute value, goes through `escapeMarkup` (`@gladoffice/platform/escape`):
  `&`, `<`, `>`, `"` and `'` become `&amp;`, `&lt;`, `&gt;`, `&quot;` and `&#39;` (the
  numeric reference is valid in HTML and in XML alike, where `&apos;` is not HTML 4's); a
  control character XML cannot hold is left out, a page break (form feed) of a PDF's text
  becomes a space (`escapeMarkup leaves out the control characters XML cannot hold`). The
  former copies differed and some left `"` alone, which let an attribute value end early.
  Escaping meant for another syntax stays where it is: CSS inside `<style>`, WebVTT cues
  (`@gladoffice/subtitles-core`) and Markdown. The CLI uses `escapeMarkup` too (its own
  `escape-html.ts`, which left `'` alone, was removed on 2026-11-18). Acceptance:
  `escapeMarkup escapes the five markup characters`, `escapeMarkup keeps an attribute value
inside its quotes`, `escapeMarkup takes numbers` (`packages/platform/tests/escape.test.ts`).

## Release process

1. Before the release: the release checks below, the language layout matrix (above),
   the final `build:web` and
   `check-web-build`, and E2E on all three engines, `e2e/web/file-menu-actions.spec.ts`
   among them (Tests, File-menu actions). The release suite started by hand before the
   release runs the last two, Lighthouse and the axe-core scan; the release gate checks its
   record for the tagged commit (`node tools/ci/release-gate.mjs`, which `bun run deploy`
   runs first; [`docs/RELEASE.md`](../RELEASE.md),
   [`docs/testing/ci.md`](../testing/ci.md) › Release gate).
2. Deploy the picture sites, the template site and the font site, then the main site
   (architecture.md, Build and hosting), from the build `release-web.yml` made on GitHub for
   the tag: its tarball is attested, and the release carries the SHA-256 manifest of every
   deployed file, which `node tools/release-manifest.mjs --check <address>` compares with a
   live site ([`docs/RELEASE.md`](../RELEASE.md) › The web build's manifest and provenance;
   owner decisions, 2026-11-28: the build is attested, not reproducible byte for byte).
3. After every deploy, also a deploy without a release: the smoke test,
   `node tools/smoke-deploy.mjs` (Apache-2.0, `tools/smoke-deploy.mjs`; `--help` lists the flags).
   It exits 1 when any check fails and prints one PASS or FAIL line per check:
   - `main-headers`: the main site's CSP (`form-action 'none'`, `object-src 'none'`,
     `base-uri`, `frame-ancestors`; the font site in `font-src`, each picture site in
     `img-src`), COOP `same-origin`, COEP `require-corp`, `nosniff`, `no-referrer`,
     `Strict-Transport-Security`, `Permissions-Policy` (no location or payment; the
     microphone for the site itself, which Record in Audio and on a video's Voice lane asks
     for, and the camera, which a recorded talk's picture asks for; the editor frames are allowed the
     microphone by `allow`, the Slides and Design ones the camera too), `no-cache` on the page; a hashed
     `assets/` script cached for a year as `immutable` without a joined `no-cache`; `sw.js` with `no-cache` and
     `Service-Worker-Allowed: /`.
   - `content-site-headers`: every page of the build's `dist-usercontent/` on the content
     origin carries `Cross-Origin-Resource-Policy: cross-origin` and its own CSP
     (`default-src 'none'`, script hashes, `sandbox allow-scripts` without same origin,
     `frame-ancestors` the main site); anything else there is framed by no one; the main
     site no longer serves `web-present.html` or `embed-frame.html` (architecture.md,
     Outside content).
   - `missing-chunk`: a hashed chunk that does not exist is not answered as JavaScript.
   - `new-links`: `/new/doc` redirects to `/#/new/doc`.
   - `site-metadata`: `llms.txt`, `agents.md`, the `.glad` schema, the web manifest,
     `robots.txt` and `sitemap.xml` with their types.
   - `font-site`: `manifest.json`, a family's `faces.json` and one WOFF2 file, each with
     `Access-Control-Allow-Origin: *` and `Cross-Origin-Resource-Policy: cross-origin`; the
     manifest `no-cache`, the font immutable.
   - `template-site`: the Presentation catalogue and its first template, public and
     `no-cache`.
   - `picture-sites`: one picture of each picture site, found through the templates
     (`img<N>-` names are on site N), and one offline thumbnail of `img3`, which no template
     names, from `packs.json`; public, `nosniff`, an image type
     (`tools/tests/smoke-deploy.test.mjs`).
   - `converter`: `convert/manifest.json`, each module's `parts.json`, its first wasm
     and data pieces (immutable) and `runner.html`, `runner.js`, `soffice.js`.
   - `app-loads`: Home shows and the service worker becomes ready, with no CSP
     violation or page error (in every browser check below too).
   - `cross-origin-loads`: in the app's page, a font from the font site loads as a
     `FontFace`, a template JSON is fetched and each picture site's picture loads with
     `crossorigin="anonymous"`.
   - `files-open`: a `.docx`, `.xlsx`, `.pptx`, `.pdf`, `.gladmusic`, `.md` and `.glad`
     (small repository fixtures) each open in their editor.
   - `converter-open`: a `.doc` opens in Docs with its text, through the converter
     (about 35 MB; `--no-convert-open` skips it).
   - `template-opens`: a website template card shows its picture from a picture site
     and opens.
   - `stale-chunk`: with the Present chunk asked for under a name the site does not
     have, as a window on an older release asks for a removed chunk, Present reloads the
     page once (the reload claimed in `sessionStorage`), and Present works after it.
4. `--only <names>` runs some of the checks. Locally the script runs against a build
   made with the site variables and served by `vite preview` and
   `tools/serve-static.mjs` (`docs/testing/e2e.md`), given the ports the build was made
   for: `--main http://127.0.0.1:4180/ --tmpl http://127.0.0.1:4181/ --img
http://127.0.0.1:4182/,http://127.0.0.1:4183/ --font http://127.0.0.1:4184/`. All 15
   checks passed so on 2026-10-25.

## Bug reports

GladOffice has no telemetry: nothing about an error leaves the device unless the user
sends it. Where the user meets an error, a **Report on GitHub** button (it was Copy
error details) opens a prefilled GitHub new-issue page in a new tab
(`https://github.com/gladoffice/gladoffice/issues/new?title=…&body=…`) and puts the same
details on the clipboard as plain text, so reporting is two clicks: the button, then
Submit on GitHub; the email route (`contact@gladoffice.com`, still named on screen) works
with the copied text. The report holds the app version (with its commit), the browser and
system (a short form such as "Chrome 131 on Windows" and the raw user agent), the
interface language, the editor (or "shell"), the time, the error message and, when there
is one, its stack (at most 4,000 characters). It never holds document content, file
bytes, file names or AI keys, and the button makes no request of its own: the user sees
the text on GitHub, edits it and decides whether to submit it.

- **The issue page.** `issueUrl` in `packages/platform/src/report-page.ts` builds the
  address from the same report as `formatErrorReport`. Title: `[<editor>] <first line of
the message>`, at most 80 characters. Body (English Markdown, not a UI string): a "What
  I did" section with a placeholder line for the user to replace, the error, the stack,
  the environment (version, browser and system, user agent, language, editor, time), the
  last uncaught error when there is one, and "No document content or file names are
  included."
- **Length.** The whole address stays at most 8,000 characters, measured after
  `encodeURIComponent`, so GitHub and the browsers take it: the stack is cut first, then
  the last uncaught error's stack, then the message (and the last uncaught error's
  message); a cut ends in "…" and never splits a character.
- **No file names and no document text.** The report (copied text, title and body) clears
  each message and stack (`packages/platform/src/report-text.ts`), rather too much than too
  little:
  - the names of the files the shell or frame knows (the open tabs' names, the frame's file,
    its sources and renames, with and without the extension) become `<file>`; they are
    registered with `setReportFileNames` (the shell: its tabs' names; an editor frame: its
    own);
  - a name ending in the extension of any format GladOffice knows (`CATEGORY_FORMATS`; every
    extension the app opens) becomes `<file>` with the words before it back to a colon or a
    quote, as they may be its own (`a file name with spaces is left out whole`, `every kind
of file the app opens is a file name in a report`);
  - a path (`/…`, `~/…`, `C:\…`, `\\server\…`) becomes `<path>` and a `file:` URL
    `file:<path>`, up to the last file name on the line, else to its end; `blob:` and `data:`
    URLs become `blob:<url>` and `data:<…>`, any other address outside gladoffice.com
    `<url>` (`a path or an address outside the app is left out`);
  - quoted text, a markup tag and a cell's sheet name become `<text>` and `<tag>`, except the
    words a browser quotes of the program (`reading 'x'`, `Failed to execute 'x' on 'Y'`); a
    JSON, XML, URL or number parser's quote of its source goes whole, and a message keeps
    its first line only, as parsers show their source in the next ones (`document text is
left out`, with the messages Chromium, Firefox and WebKit gave; `what names only the
program stays`);
  - a stack keeps the message it starts with, cleared the same way, and the lines that name
    code and where it is (`a stack keeps the lines that name code and clears the message
before them`).

  Tests: `packages/platform/tests/report-text.test.ts`. No pattern can tell a bare word of the
  document, or a bare folder name without an extension, from the message around it: a message
  of our own puts such a piece in quotes.

- **Who opens the tab.** The page whose button was clicked opens it with `window.open`
  (`noopener,noreferrer`) before anything awaits, so popup blockers let it through: the
  shell for its panels and notices and for Code & Text and Music, the editor frame
  (`apps/web/src/editor-runtime.ts`, same origin, not sandboxed) for its own toasts, and
  the PDF editor's error dialog for itself. Then the copy runs. The report's text is in no
  first open: the shell and each editor frame fetch it right after their first paint
  (`loadReportPage`), so the click finds it loaded, offline and after a new deploy too. If
  that fetch failed, the click tries again, and without it opens the issue list and copies
  nothing (`without the text of the report, the click opens the issue list and copies
nothing`, `packages/platform/tests/error-report.test.ts`).
- **Where.** The tab's failure panel ("Could not open …", shell.md › Opening) shows the
  button and the two addresses under Try again; an error notice (role `alert`) has the
  button beside Dismiss; a part of the shell that fails to render (Home) is
  replaced by a crash panel with Try again, the button and the addresses, and the open
  editors keep running; the PDF editor's error dialog has the button and the addresses
  next to OK, but not when it names a mistake in what the user entered: a wrong password, a
  value the form refuses, a field name that is taken or has a dot, letters no font has (`a
mistake in what was entered asks for no report`,
  `apps/pdf/tests/app/error-dialog-report.test.ts`); an editor's own error toast or status error has the button too: Docs and
  Sheets error toasts (Docs also toasts the failures it writes to its status bar: print,
  compare, new document, picture export), Slides and Design toasts for a failed action
  and the Export dialog's failure line, Music's status line for a failed playback, import,
  export or example song, and Code & Text's status line for a failed Word export (Music
  and Code & Text showed these in a browser alert before, which cannot hold a button).
- **Only for unexpected failures.** A refusal about the user's own input is told, never
  offered for a report: a file name with another extension (`wrong-extension`), a folder
  that is not a GladOffice document (`not-a-package`), a document made by a newer GladOffice
  (`newer-package`, `newer-file`) or of another kind (`other-kind`), a recent file the user did not
  let the browser read (`read-denied`), a folder picked for
  Keep history in a folder… that does not hold the document, a password not given, a file under
  a password or an encryption that cannot be opened here, and no connection to download the
  converter. The last three carry `input` on their error; the open's `failed` message takes it
  along, and the tab's failure panel then keeps Try again and leaves the report out. `isInputError` in
  `@gladoffice/platform/error-report` decides it once, following an error's `cause`:
  `canCopyEditorError(error)` is false for such an error (the editors' error toasts, the
  Export dialog's failure line, Code & Text's and Music's status errors), the shell's `notify`
  given the caught error (its open, save and Keep history failures) shows its error notice
  without the button, and the shell's answer to an editor frame's export (`exported`)
  carries `input: true`, so the frame's error is told apart too (desktop trial build,
  2026-12-09). Tests: `a refusal about the user's own input offers no report`
  (`packages/platform/tests/error-report.test.ts`), `an error notice about the user's own
input offers no report` (`apps/web/tests/components/error-report-ui.test.ts`), `an export
refused for its file name reaches the frame as the user's input`
  (`apps/web/tests/editor-file-bridge.test.ts`), `a refusal about the user's own input or a
missing connection offers Try again, no report` (`apps/web/tests/components/error-report-ui.test.ts`).
- **The addresses look like the app's links.** The two addresses (GitHub Issues and the
  email) take the accent colour (`--accent`), visited or not, in both themes, never the
  browser's default blue and purple (UI audit, 2026-11-17). Acceptance: `the failure
panel's links use the accent colour in both themes` (`e2e/web/shell-basics.spec.ts`).
- **One shared action.** Editors call `copyEditorError` in `@gladoffice/platform/error-report`,
  which hands the error to the host's handler: the shell page's for Code & Text and Music,
  the editor frame's (`apps/web/src/editor-runtime.ts`) for the others, which builds the
  report there (the user's click is in the frame), opens the issue page, copies the text
  and asks the shell to say so (`error-details-copied` with the issue address).
  An editor shows the button only while a handler is set (`canCopyEditorError`).
- **Uncaught errors.** The shell page and each editor frame listen for `error` and
  `unhandledrejection` and keep the last one (`watchUncaughtErrors`). Nothing is shown
  for it; the next report carries it under "Last uncaught error" with its time and
  stack, unless it is the error being reported.
- After a report the shell says that the issue page opened and the details were copied
  for an email, with an **Open GitHub Issues** action that links to the same prefilled
  page (a link the user follows, in a new tab). The action stays: it is the way through
  when a popup blocker or the desktop app's web view stopped the tab from opening, which
  the page cannot detect (`noopener` returns no window). Acceptance: `the report notice
links to the prefilled issue page in a new tab`
  (`apps/web/tests/components/error-report-ui.test.ts`). When the clipboard
  refuses, it says so and still names both addresses.
- The builders are `formatErrorReport` and `issueUrl`, which the shell and the editors reach
  through `openErrorReport` in `@gladoffice/platform/error-report`; the shell's wrapper is `apps/web/src/lib/bug-report.ts`.
- Acceptance (unit): `an error report names version, browser, editor and error, and no
document content` (`packages/platform/tests/error-report.test.ts`), `a long stack is
cut`, `an error report reads a thrown string or object`, `copying an error report falls
back to a selected text area`; `the failure panel opens the issue page and copies a report
with the editor's stack` (`apps/web/tests/components/error-report-ui.test.ts`), `an error
notice offers Report on GitHub; a status notice does not`, `a crashed part of the shell
shows the crash panel and recovers with Try again`; `an editor that fails to start sends
its stack to the shell` (`apps/web/tests/editor-runtime-failure.test.ts`); `the PDF error
dialog opens the issue page and copies an error report without the file name`
  (`apps/pdf/tests/app/error-dialog-report.test.ts`).
- Acceptance, second pass (unit): `an uncaught error or rejection is kept for the next
report`, `a report names the last uncaught error unless it is the one reported`, `an
editor's Copy error details goes to the host's handler` (`packages/platform/tests/error-report.test.ts`);
  `an editor frame opens the issue page and copies a report with its kind and the last
uncaught error, without its file name, and tells the shell`
  (`apps/web/tests/editor-runtime-error-report.test.ts`); `an editor error toast offers
Report on GitHub` (Docs and Sheets share the toast: `packages/ui/tests/toast-host.test.ts`); `a
failed action's toast offers Report on GitHub` (`packages/artboard/src/components/overlays.test.ts`);
  `a failed import shows its error in the status line with Report on GitHub`
  (`apps/music/tests/import-export.test.ts`); `a failed Word export shows its error with
Report on GitHub` (`apps/code/tests/chrome.test.ts`).
- Acceptance, issue page (unit, `packages/platform/tests/error-report.test.ts`): `the
issue address is a GitHub new-issue page whose title and body decode to the report`,
  `the issue title names the editor and the first line of the message, cut to 80
characters`, `a huge stack and a non-ASCII message keep the issue address under 8,000
characters`, `the report replaces known file names, file-like names and blob, data and
file URLs and local paths`, `the browser and system read from common user agents`.

## Security: exports

Every export carries no script, no event handler, no `javascript:` URL and no remote load
that comes from the document's own content (security review 2026-11-13). Our own
deliberate scripts stay (the exported site's runtime, the deck runtime, the 3D viewer
module) and cannot be injected into. Each exporter is tested with a hostile document read
the way any file is read:

- Website, app, design and deck HTML (single file and folder): text, layer names, links,
  run links, picture addresses, colours, fills and font names holding markup, handlers,
  `javascript:`/`data:text/html` URLs, remote addresses, `url()` and `@import`; an embed
  snippet runs in an opaque origin; an SVG picture is a file of the folder only when inert
  (`inertSvg`; editors/design.md, HTML export formats); video
  or audio from outside the file refuses the file (`packages/artboard/src/export/html/
untrusted.test.ts`: `an exported website from someone else’s document carries no script,
handler, javascript: URL or remote load from its content`).
- Docs HTML and Markdown exports and Markdown to .docx: a link is written only when its
  target is http, https, mailto or a bookmark, and a target cannot close its attribute;
  any other link stays its text (`packages/docs-core/tests/link-scheme-allowlist.test.ts`:
  `the HTML export of an opened .docx carries only safe link targets, quoted`;
  `packages/markdown-docx/tests/markdown-docx.test.ts`: `a .docx made from Markdown links
only to http, https, mailto and bookmarks`).
- PowerPoint: a hostile .pptx opened in Slides and exported as a website, and a hostile
  .glad saved as .pptx, which links only to safe addresses and refers to no picture
  outside the file (`packages/artboard/src/export/untrusted-pptx.test.ts`).

One deliberate exception: Markdown to HTML keeps a remote picture (`![…](https://…)`), as
its author wrote it, the way an exported site loads the embeds its user added (owner rule
in AGENTS.md; lead decision, 2026-11-13). Nothing else from the Markdown runs or loads
(`markdown-docx.test.ts`: `Markdown to HTML keeps a remote picture as its author wrote it
(a deliberate exception), and nothing that runs`). Changing either side is a decision,
not a fix.

## Data safety

What survives when the browser crashes, the tab is discarded or the connection drops
(audit 2026-10-25). Every editor (Docs, Sheets, Slides, Design, Website & App, PDF, Code
& Text, Music) uses the shell's one recovery path (shell.md › Recovery); no editor keeps
drafts of its own.

- **Recovery copies.** An edit reports `dirty`; once input has rested the shell asks the
  editor for a background capture, in idle time, and writes it to IndexedDB
  (`gladoffice-browser-v1`, store `autosaves`), as the editor would save it, except where the
  file's own format does not hold the document (What a copy holds, below) and a layered
  picture's (image-editor.md, Recovery copies). Input rests
  after 3 s with no key pressed and no pointer held down, in the shell page and in every
  editor frame (the shell listens on each same-origin frame's window; an edit report counts
  as input too, so an editor whose events the shell cannot see still delays it). The
  capture then runs in an idle callback (`requestIdleCallback` with a 1 s timeout, else a
  short timer). A capture never waits for rest more than 15 s: under continuous typing or a
  long drag it runs anyway 15 s after it was first wanted, so at most 15 s of edits are
  only in memory, as before (audit 2026-11-24: a capture right after typing in a 19.8 MB
  .docx was a 1.1 s long task, so it no longer runs 1.2 s into a pause). Dirty tabs are
  captured again every 15 s, through the same wait, and whenever the page is hidden
  (`visibilitychange`, at once, without the wait), so a tab the browser discards or a
  phone kills in the background has a copy of everything typed before it was hidden. A
  new document gets its first copy once input rests, 1.8 s after it mounts at the earliest; until
  a copy holds an edit of it, one waits at most 3 s for rest, not 15 s, so several new documents
  edited one after another each have theirs (`new documents edited one after another each have a
copy within 4 seconds, while the typing goes on`, `typing for a minute into a new document makes
four copies: only the first one comes sooner`: three before, whatever its size). The stored
  session names it from its first edit on, and marks an opened file as edited from then on too: lost
  before its first copy, it shows its file with the same notice (`an opened file edited and lost
before its first copy is named too, and stays as it was`). If the page goes before a copy with an edit is stored,
  a new document comes back as a tab of its name, empty or as it began, and the notice says that it
  was opened without the latest changes (`a new document whose copy was not ready comes back after
a crash as an empty tab of its name, and is named`, `a new document whose only copy is older than
its first edit is named too`, `apps/web/tests/workspace-new-document.test.ts`). By design a crash
  loses what was typed since the last copy: for a new document about the first 4 s and the time its
  editor takes to make the copy, later up to 15 s and that time, or the pause below.
  The first copy stored, like any user data, asks once for persistent storage
  (mobile.md, Keep local copies). Every editor reports each edit (Docs also each change
  of a setting outside the text: page colour, sections, header and footer, styles…), so
  the 15 s capture skips a tab with no edit since its last copy: a large PDF or workbook
  left open unsaved is not serialized again and again. A tab restored from its copy has
  that copy as its last one: it is captured again only after an edit, not when its editor
  first reports the document clean (the copy stays byte for byte what was stored; acceptance:
  `a tab restored from its copy is not captured again until an edit`). A hidden page captures at
  once every tab with an edit since its last copy, and an unsaved one pressed or typed in since: a
  cell or a header still being typed is no reported edit yet. After a copy, or a try that failed, that
  took longer than a second, the tab gets no other for three times as long, at most 20 s; a crash
  can then lose the edits of that pause too. What was edited while a copy was being
  made is copied when the pause ends, not at the next 15 s round (`a slow copy is followed by a pause of three times its own time, at
most 20 seconds`). The copy of a new document nobody has edited is
  followed by no such pause: it holds nothing, so its time (an encoder that loads) says nothing about
  the next (`a slow copy of a new document nobody edited is followed by no pause`,
  `apps/web/tests/workspace-recovery.test.ts`). A hidden page has no such pause, and when a copy was
  being made as it was hidden, another follows if something was edited since.
- **Before a file's own script** (`EditorContext.keepWork`, `lib/workspace/keep-work.ts`): a script
  that hangs the page takes every tab with it. So the editor first asks the shell, which makes the
  copies a hidden page would and answers once they and the session are stored. When one cannot be
  stored, or its editor cannot answer now, a notice names the document and the editor does not run
  the script (svg-editor.md, A script that never returns). Acceptance
  (`apps/web/tests/keep-work.test.ts`): `keepWork answers once the unsaved work of every tab is in
its recovery copy`, `keepWork during a copy waits for one more, with the edit made meanwhile`,
  `keepWork says no, and why, each time the work could not be kept`.
- **What a copy holds.** The whole open document. Where the file's own format cannot hold it, the
  copy never leads to less or something else being written over the file. A Docs .txt, .md or .html
  then has a .docx copy marked `asNew` (docs-markdown-ui.md), restored as a new document of that
  format (shell.md, Restore). A text file whose chosen encoding lacks a character has a copy in
  UTF-8 marked `saveAsFirst` (conversions.md, section 1): the restored tab's first Save asks where.
- **One file in two windows.** One recovery copy per file, whichever window wrote it last.
  Only one window edits a file at a time (shell.md, Same file in several windows): a window
  that loses editing to Edit here writes its unsaved edit to the copy at once, and a read-only
  window writes no copy without an edit of its own, so it never replaces the editing window's
  newer one.
- **Crash or kill.** No `beforeunload` work is needed: the tab list (`shell.session`)
  and the copies are already stored. On the next start each tab comes back, unsaved
  when its copy differs from its saved file; copies no tab claims are offered in one
  notice. At most the last 15 s of edits are lost (more after a slow copy and in the cases below). A recording
  under way (Audio, a video's Voice lane, a screen recording) lives in memory only until it
  stops and is in the document: a crash or kill loses all of it. Closing or reloading asks
  first (shell.md, Long actions).
- **Deferred captures.** A background capture waits while it would interrupt the user:
  Sheets while a cell is being edited or a pointer is down, Slides only while a pointer is
  down (a drag), Docs while a header, footer or text box is edited in place, Image while a
  Mesh warp, Liquify, a Move frame or a text box is open (a capture would apply it; acceptance:
  `a background capture waits while a picture warp is open`) or a press is held (a stroke, a
  drag: the capture never cuts it, however long it lasts; `a press held is a reason for a
recovery copy to wait: held() until its release`), while the dialog of Layer Style or an
  adjustment layer is open (its preview is in the document, and Cancel is no edit that would
  replace the copy; `a recovery copy waits while a dialog's preview is on the picture`; any other
  dialog holds up no copy: `a recovery copy is made while a dialog without a preview on the
picture is open`), or while a long action holds the editor
  (an agent's batch, Smart Upscale & Enhance's dialog: the copy would hold what may roll back).
  Design never
  waits. A text box being typed in on a slide or a design is captured as typed and stays
  open (the capture reads `documentNow`, which holds the open edit), so a long text edit is
  never only in memory. Leaving the window or the edit lets it run; until then a crash
  loses that draft.
- **Failures are shown.** A copy that cannot be written (storage full, blocked) is an
  error notice once per message, and the tab stays unsaved. Storage that cannot open at
  all is a notice at start.
- **Offline.** The service worker keeps the shell and every editor's files once fetched:
  an editor opened once, in a browser tab or the installed app, opens offline with its
  likely parts (save, print, export, common dialogs); its rare parts (AI, rare dialogs)
  need a first use online in a browser tab. The
  installed app also prefetches all editors when idle, so each opens offline for the
  first time; on a metered connection (Save-Data, cellular, 2G/3G, or a phone or tablet
  that gives no connection type) only the editors this browser used before (shell.md,
  No editor before the first open). A browser tab preloads, after 10 s idle on an
  unmetered connection, the openings of Docs, PDF, the artboard editor and the editors
  used before, and no other editor it has not opened. The installed app with the full
  offline choice (shell.md, Install) also holds the office converter, every OCR language
  and Remove Background's WebAssembly build, so they work offline without a first use.
  Offline, these need the network unless
  used before: templates, library pictures and fonts from their sites, the office
  converter (.doc, .xls, .ppt, .odt…), OCR languages, interface languages never loaded,
  and the AI provider. Opening an editor that never downloaded shows the failure panel
  with Try again. Saving works offline (File System Access or a download).
- **Limits.** Copies live in this browser profile only. Safari removes a site's storage
  after seven days without a visit unless the app is installed; clearing site data
  removes them in every browser, and so does the Install dialog's **Clear all data…**
  (shell.md, Install › Storage), after a confirmation; its **Clear offline downloads**
  never touches them. A private window keeps them until it closes. In Safari
  outside the installed app, the "Restored n tabs" notice, the unclaimed-copies notice and
  Home's install hint add one line: "Safari keeps unsaved copies for 7 days; install the
  app to keep them" (the hint's line goes when the hint is hidden; in the hint it follows the
  hint's own sentence after a space). Acceptance (unit, `apps/web/tests/components/home.test.ts`):
  `in Safari the install hint adds the 7-day sentence after its own`.
- Acceptance (unit, `apps/web/tests/workspace-recovery.test.ts`): `an edit gets a
recovery copy once input rests 3 seconds`, `typing keeps the recovery copy waiting`, `a
held pointer keeps the recovery copy waiting`, `the 15 second capture waits for input to
rest too`, `a hidden page writes the recovery copy at once`,
  `edits after the first are still copied every 15 seconds` (continuous typing, the upper
  bound), `a tab with no edit since
its last copy is not captured again`, `a hidden page copies an unchanged tab again only when it was
touched since`, `a slow copy is followed by a pause of three times its own time, at most 20 seconds`, `a hidden
page waits for no pause, and copies once more what was edited during a copy`, `copies that do not
fit in storage are followed by the same pause`,
  `a layered picture's copy that storage has no room for is made again as a small one`, `a hidden page captures every unsaved tab at once, not only the active
one`, `an unsaved new document comes back after a crash`, `a recovery
copy that cannot be written is reported once and the tab stays unsaved`, `in Safari the
restore notices say copies last 7 days unless installed`; with the existing Recovery
  tests in shell.md. Elsewhere: `a slide or design text edit is captured as typed and
stays open` (`packages/artboard/src/mount.test.ts`), `Slides waits only for a pointer
gesture, not for a focused text box` (`apps/web/tests/capture-state.test.ts`), `every
Docs setting change is reported as an edit` (`apps/docs/tests/settings-edits.test.ts`),
  `only Safari outside the installed app keeps copies for 7 days` (`apps/web/tests/install.test.ts`),
  `input in an editor frame counts, and a release outside the window ends a held pointer`,
  `a wait for input to rest ends at its limit under continuous input`
  (`apps/web/tests/idle.test.ts`).
- Acceptance (E2E, Chromium, `e2e/web/data-safety.spec.ts`): `<kind>: an unsaved edit
survives a browser crash` for Sheets, Slides, Design, PDF, Code & Text and Music (the
  page closes without `beforeunload`; a new page in the same profile restores the tab
  unsaved with the edit); Docs: `docs: unsaved edits survive a reload and still ask to
save on close` (`e2e/web/corpus.spec.ts`). Offline first opens: `<kind>: prefetched by
the installed app, then created for the first time offline` (`e2e/web/offline.spec.ts`) for Docs,
  Sheets, Slides, Design, Code & Text and Music.

## Release checks (before each release)

Lighthouse and the axe-core scan run in the Release suite (full) (`docs/testing/ci.md`;
owner decision, 2026-11-22), started by hand before every formal release; the rest of this
list stays manual ([`docs/RELEASE.md`](../RELEASE.md) › Release checks still done by hand).

- **Lighthouse ≥ 95** (Alpha: performance report-only; Beta: restore ≥ 95; owner
  decision, 2026-11-22) on Home and on each editor's first open (`/#/new/<type>`, every Home
  create card the default build ships), mobile and desktop presets, performance,
  accessibility, best practices and SEO, each the median of three runs:
  `node tools/lighthouse-pages.mjs <preview url> --runs 3 --out <dir>` prints the table and
  the audits that hold a category under 95, and exits 1 when a median is under 95
  (`tools/tests/lighthouse-pages.test.mjs`). Every run sees the same local day (`MEASURED_DAY`), as
  Home's template strip changes daily: a hard one, whose first card has a picture over its
  whole page, larger than the subtitle and so the largest paint. When the catalogue moves
  another template there, choose another such day (`on the day Lighthouse measures, the first
card of the Home strip has a picture over its whole page`,
  `packages/templates/src/shelf-core.test.ts`). With `--perf-report-only`, which the full and
  sites suites pass during Alpha, performance is printed in the table but never fails;
  accessibility, best practices and SEO still must reach 95 (`during Alpha
--perf-report-only prints performance but only the other three fail`). Beta removes the
  flag from `.github/workflows/release-suite.yml` to restore the performance gate. The full suite's `lighthouse` job runs it on a
  dedicated runner, against the build without the converter. When only performance fails
  there, re-measure performance locally on an idle machine against the production build
  with the converter (`GLADOFFICE_CONVERT_DIR`, as a deploy has it): performance follows the
  CPU of the moment (the same build scored 30–79 for Docs mobile and 68–99 for Code
  desktop on a shared machine at a load of 12–60); the other three categories do not.
- **Lighthouse LCP check** (owner decision, 2026-11-26; by hand before every formal release,
  on an idle machine; the procedure is in [`docs/RELEASE.md`](../RELEASE.md) › Release checks
  still done by hand): **target, the median mobile LCP of every page is at most 3.0 s in Alpha**
  (owner decision, 2026-12-14, was 2.5 s: Lighthouse's simulated LCP counts the initial scripts
  before the first paint, docs/perf.md › Heading in the HTML), on
  Home and each editor's first open, both presets, three runs each. `node
tools/lighthouse-pages.mjs <url> --runs 3 --lcp` adds docs/perf.md's table (per page the
  median mobile LCP in seconds, TBT, CLS and score, and the desktop LCP and score; a mobile LCP
  over the target in bold) and exits 1 when a mobile median LCP is over the target or missing.
  `node tools/release-lcp-check.mjs` is the one command: it refuses a machine whose 1-minute
  load is over 1.5 (exit 2), serves `dist/` with `vite preview` on 4174 (or takes `--url`),
  measures with the local Chrome (`CHROME_PATH`, else the system Chrome, else Playwright's
  Chromium) and writes the header, the tables and every report to `../tmp/lcp-release-<stamp>/`.
  Acceptance (`tools/tests/lighthouse-pages.test.mjs`): `a report gives its LCP in seconds, TBT
in milliseconds and CLS, and the median keeps them exact`, `the LCP table gives each page both
presets and marks a mobile LCP over the target`, `a mobile median LCP over the target fails
the check, a desktop one never does`; (`tools/tests/release-lcp-check.test.mjs`): `the check
refuses a machine that is not idle`, `the check measures with the local Chrome: CHROME_PATH,
else the system Chrome, else Playwright`, `the check runs the release measurement: three runs,
both presets, the LCP target`.
- **Accessibility scan**: the axe-core scan of the app (`bun run check:a11y`), in the full
  suite's `a11y` job; screen-reader spot checks stay manual.

  2026-10-25, branch `feat/release-checks` (shared machine, load 12–60; a bold score is
  under 95). Before the fixes:

  | Page    | Preset  | Performance | Accessibility | Best practices | SEO |
  | ------- | ------- | ----------- | ------------- | -------------- | --- |
  | home    | mobile  | **63**      | 100           | 100            | 100 |
  | home    | desktop | **50**      | **96**        | 100            | 100 |
  | docs    | mobile  | **70**      | 100           | 96             | 100 |
  | docs    | desktop | **71**      | 100           | 96             | 100 |
  | sheets  | mobile  | **60**      | 100           | **92**         | 100 |
  | sheets  | desktop | **62**      | 100           | **92**         | 100 |
  | slides  | mobile  | **57**      | 100           | 100            | 100 |
  | slides  | desktop | 96          | 100           | 100            | 100 |
  | pdf     | mobile  | **63**      | 100           | 100            | 100 |
  | pdf     | desktop | **94**      | 100           | 100            | 100 |
  | design  | mobile  | **46**      | 100           | 100            | 100 |
  | design  | desktop | **64**      | 100           | 100            | 100 |
  | website | mobile  | **63**      | 100           | 100            | 100 |
  | website | desktop | **86**      | 100           | 100            | 100 |
  | code    | mobile  | **73**      | 100           | 96             | 100 |
  | code    | desktop | **68**      | 100           | 96             | 100 |
  | music   | mobile  | **69**      | **92**        | 96             | 100 |
  | music   | desktop | **92**      | 95            | 96             | 100 |

  Fixed: Home's Open file shortcut hint and the template cards' category line had too
  little contrast; the Home strip arrived above the recent files and moved them (layout
  shift 0.10 on Home, and on every editor opened from Home: now 0, see shell.md, Home
  strip); zod's `new Function` probe broke the CSP in Sheets, Code & Text and Music (see
  architecture.md, Build and hosting); Music's tab list held its sheet handle, its panel
  headings skipped a level and its secondary text had too little contrast; the Docs
  404 on `convert/manifest.json` came from a build without the converter. After:

  | Page    | Preset  | Performance   | Accessibility | Best practices | SEO |
  | ------- | ------- | ------------- | ------------- | -------------- | --- |
  | home    | mobile  | **65**–**82** | 100           | 100            | 100 |
  | home    | desktop | **45**–**79** | 100           | 100            | 100 |
  | docs    | mobile  | **30**–**69** | 100           | 100            | 100 |
  | docs    | desktop | **67**–**92** | 100           | 100            | 100 |
  | sheets  | mobile  | **59**–**65** | 100           | 100            | 100 |
  | sheets  | desktop | **61**–**64** | 100           | 100            | 100 |
  | slides  | mobile  | **75**–**78** | 100           | 100            | 100 |
  | slides  | desktop | **74**–**77** | 100           | 100            | 100 |
  | pdf     | mobile  | **63**–**72** | 100           | 100            | 100 |
  | pdf     | desktop | **70**–**94** | 100           | 100            | 100 |
  | design  | mobile  | **48**–**87** | 100           | 100            | 100 |
  | design  | desktop | **60**–**73** | 100           | 100            | 100 |
  | website | mobile  | **79**–**81** | 100           | 100            | 100 |
  | website | desktop | **73**–**75** | 100           | 100            | 100 |
  | code    | mobile  | **72**–**77** | 100           | 100            | 100 |
  | code    | desktop | **77**–99     | 100           | 100            | 100 |
  | music   | mobile  | **73**–**78** | 100           | 100            | 100 |
  | music   | desktop | **77**–95     | 100           | 100            | 100 |

  Left, performance only (two runs each, so ranges): total blocking time from the
  editors' own start-up on the mobile preset's slowed CPU (Sheets' bundle alone 4.3 s of
  script, Docs 0.7 s, the shell's Svelte chunks 0.5–0.9 s; the Home strip mounts in one
  480 ms task); a late simulated largest paint on desktop (Home's first strip thumbnail,
  painted at about 5 s; in the editors the shell's loading label, since the editor's own
  paint is inside its frame); a layout shift of 0.12–0.20 in PDF's first open
  (`main > div.relative`). Each needs its own work (splitting the editors' start-up,
  painting the strip's first thumbnails earlier), not a small fix.

  **2026-10-26 idle-machine release measurement**, branch `fix/release-perf`,
  Lighthouse 13.5.0, production build with the 2026-10-15 converter, Vite preview
  on port 4291. All nine pages and both presets were measured sequentially, with
  a fresh Chromium profile each time, three runs per score; the table gives the
  median of the three reported category scores. The extra third run covers every
  page because the first two varied by more than ten points on some pages.
  No build, test or other benchmark ran during Lighthouse. One-minute load was
  0.75 before the final series and 0.70 before the third run (99% CPU idle before
  both); sampled load during Lighthouse was 1.34–3.27. The first diagnostic pair,
  before the shell refinements, started at load 0.50.

  | Page    | Preset  | Performance | Accessibility | Best practices | SEO |
  | ------- | ------- | ----------- | ------------- | -------------- | --- |
  | home    | mobile  | **93**      | 96            | 100            | 100 |
  | home    | desktop | 100         | 96            | 96             | 100 |
  | docs    | mobile  | **81**      | 100           | 100            | 100 |
  | docs    | desktop | 100         | 100           | 100            | 100 |
  | sheets  | mobile  | **70**      | 100           | 100            | 100 |
  | sheets  | desktop | 95          | 100           | 100            | 100 |
  | slides  | mobile  | **92**      | 100           | 100            | 100 |
  | slides  | desktop | 100         | 100           | 100            | 100 |
  | pdf     | mobile  | **94**      | 100           | 100            | 100 |
  | pdf     | desktop | 100         | 100           | 100            | 100 |
  | design  | mobile  | **94**      | 100           | 100            | 100 |
  | design  | desktop | 100         | 100           | 100            | 100 |
  | website | mobile  | **90**      | 100           | 100            | 100 |
  | website | desktop | 100         | 100           | 100            | 100 |
  | code    | mobile  | **92**      | 100           | 100            | 100 |
  | code    | desktop | 100         | 100           | 100            | 100 |
  | music   | mobile  | **92**      | 100           | 100            | 100 |
  | music   | desktop | 100         | 100           | 100            | 100 |

  All accessibility, best-practices and SEO medians meet 95. Home's 96 accessibility
  comes from label/content-name mismatches; desktop best practices is 96 from a
  thumbnail's responsive image size. The desktop performance minimum is Sheets at 95.

  Fixed during this pass: Home's format bubbles use CSS to wrap whole extensions
  below a clipped first line, including enough intrinsic width for `.gladmusic`;
  they no longer install per-bubble resize observers or read layout at mount.
  Home's bubble-attributed forced reflow was 36–38 ms in the diagnostic mobile
  reports and is absent in all three final mobile reports. The closed command
  palette no longer constructs its dialog and command list. Initial JavaScript is
  89.2 KiB Brotli (150 KiB limit). The score ranges still overlap the diagnostic
  pair, so these runs do not establish a general performance-score improvement.

  **Remaining mobile performance work.** Every mobile median is below 95. FCP is
  about 1.9–2.0 s and LCP about 2.1–2.3 s under the mobile network/CPU preset;
  blocking at component and editor startup accounts for the remaining loss.
  The source descriptions are inferred from Lighthouse task attribution and the
  modules owning the startup paths; some tasks remain unattributed. Median TBT
  and the three performance scores, in run order:

  | Page    | Scores   | Median TBT (ms) | Startup work that needs splitting                                                                                                                         |
  | ------- | -------- | --------------: | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | home    | 92/95/93 |             224 | Shared Svelte shell and shelf component mount; a 231 ms shared-UI task in the first final run.                                                            |
  | docs    | 81/72/81 |             640 | Docs controller and UI bootstrap: a 367 ms unattributed task and a 261 ms shared editor-module task in the first final run.                               |
  | sheets  | 70/64/73 |            1472 | Univer bootstrap: an 841 ms unattributed task plus 242 ms in the Sheets bundle in the first final run; 2.8 s TBT in the slowest run.                      |
  | slides  | 92/88/96 |             259 | Artboard/PageRenderer initialization and shared UI; 162 ms renderer and 151 ms shared-runtime tasks in the first final run.                               |
  | pdf     | 94/97/94 |             190 | PDF/shared UI mounting; a 223 ms shared-UI task in the first final run. CLS stays at 0–0.0021, so the earlier workspace reservation holds.                |
  | design  | 97/91/94 |             194 | Artboard/PageRenderer initialization and shared UI; a 188 ms renderer task in the first final run.                                                        |
  | website | 90/95/84 |             315 | Artboard/PageRenderer initialization and shared UI; a 199 ms renderer task in the first final run.                                                        |
  | code    | 96/92/89 |             248 | Shared Svelte startup dominates the listed tasks (136 and 110 ms in the first final run), before further CodeMirror initialization work.                  |
  | music   | 93/92/74 |             261 | Shared Svelte mount and initial notation; shared-UI tasks of 163 and 131 ms in the first final run. The slowest run also has a late Speed Index (10.9 s). |

  These remaining changes require restructuring shared component mounting and the
  editors' synchronous bootstrap into separately scheduled phases. Splitting
  Univer or the artboard/Docs mount is larger than a local release-check fix;
  moving the current long task behind a timer would only move the interruption.
  Keep all nine mobile targets open in TODO.md. Exported website layout is unchanged;
  no JavaScript layout was added to an export.

- **Startup scheduling** (2026-10-25; shell refinements 2026-10-26). Home format
  bubbles fit whole extensions with CSS instead of per-bubble layout reads, and the
  command palette builds its list only when opened (shell.md).
  Home defers loading its template shelf while
  an editor is active and cancels pending idle loads; returning Home still loads its
  daily cards and opens previews normally. Visible cards start loading their template before the page-renderer
  chunk, and mount live previews in separate tasks, each after a paint of the one before, so
  that the first card's picture does not wait for the row and its fonts. A card asks for the font
  files of what it shows before its turn, not as it is drawn: each frame in which a file arrives
  lays out all of Home again, so a row's files come together (`the font files of what a card shows
are asked for before its turn to draw`). Not with Chinese, Japanese or Korean text, whose fonts
  have too many files for it to help. Offscreen cards keep
  their fixed-size palette placeholders (`previews ready together are drawn one a frame, and a
card out of view takes no frame`, `packages/artboard/src/gallery/TemplateCard.test.ts`). PDF reserves its sidebar and stage while the
  first document loads; its chrome gets a separate task before opening the file.
  The welcome screen is omitted during loading, so the page arrives without moving
  the workspace. A source that cannot open still shows its password/error dialog.
  Acceptance (`e2e/web/startup-performance.spec.ts`): `an editor first open leaves the
Home template strip unloaded until Home is opened`, `an unknown new-document link returns
to Home with working templates`, `a new PDF paints its page without
first painting the welcome screen`, `Home draws visible previews and loads the last
card when scrolled into view`. PDF unit: `a new PDF mounts its document workspace
without an intermediate welcome screen` (`apps/pdf/tests/app/mount.test.ts`).

  2026-10-25 targeted production-build comparison, including the converter, one run
  per page and preset. The shared machine had a load of about 9 before and 6–7
  after; these are diagnostics, not the idle-machine release check. TBT is in ms;
  long tasks are the audit's listed count / longest duration in ms; LCP is in seconds.

  | Page   | Preset  | TBT before → after | Long tasks before → after | CLS before → after | LCP before → after |
  | ------ | ------- | -----------------: | ------------------------- | ------------------ | ------------------ |
  | home   | mobile  |         1998 → 356 | 13 / 1548 → 9 / 323       | 0.0000 → 0.0016    | 2.33 → 2.17        |
  | home   | desktop |           435 → 88 | 7 / 225 → 3 / 126         | 0.0000 → 0.0003    | 7.67 → 5.55        |
  | sheets | mobile  |        2546 → 1734 | 17 / 1675 → 12 / 1070     | 0.0022 → 0.0000    | 2.10 → 2.27        |
  | sheets | desktop |          135 → 304 | 4 / 219 → 5 / 325         | 0.0000 → 0.0000    | 9.14 → 0.50        |
  | pdf    | mobile  |          336 → 588 | 8 / 278 → 9 / 279         | 0.2013 → 0.0022    | 2.04 → 2.27        |
  | pdf    | desktop |             70 → 8 | 5 / 100 → 3 / 63          | 0.1197 → 0.0000    | 11.92 → 0.53       |

  Home's mobile shelf-attributed task is 173 → 80 ms. Its renderer is no longer a
  static import of the strip, and direct `#/new/…` links do not request the hidden shelf.
  Sheets mobile still lists a 1,070 ms unattributed task and a 294 ms Sheets-bundle
  task. PDF mobile lists shared-UI tasks of 279 and 174 ms and an unattributed task
  of 256 ms. Its workspace width stays fixed while opening (the phone E2E), and
  CLS falls from 0.2013 to 0.0022 on mobile and from 0.1197 to 0 on desktop.

  Blocking time did not improve everywhere: Sheets desktop and PDF mobile are
  higher in this pass, and Home desktop's largest paint is still late. Performance
  scores after are Home 89/76, Sheets 69/85 and PDF 82/100 (mobile/desktop); the
  other three categories are 100 in all six before and after reports. Keep the
  full Home-and-eight-editors release measurement open until the machine is idle.
  The build check passes at 85.2 KiB Brotli initial JavaScript (150 KiB cap).

- **Accessibility scan** (axe-core; owner decision 2026-11-22: a manual release check, next to
  Lighthouse, never on pushes, pull requests, the nightly run or a deploy): Home, Settings,
  Download & storage, the template library, the Other viewers and Batch convert pages, every
  editor with its File menu open and every viewer, against the production preview, on an
  idle machine:
  `GLADOFFICE_TEST_URL=<preview url> GLADOFFICE_A11Y_REPORT=../tmp/a11y/axe.jsonl flock ../tmp/e2e.lock bun run check:a11y`.
  Every test passes; the report lists each violation, one JSON line each, and the Tab walk of each editor (`axe-tab.jsonl`)
  ([accessibility.md](accessibility.md), Automated scan).
- **Screen readers** (the owner, by hand; they cannot run on the Linux build machine).
  VoiceOver with Safari on macOS and NVDA with Firefox (or Chrome) on Windows, in English and
  one other language; for each, the spot checks below are heard as described
  ([accessibility.md](accessibility.md), Screen readers):
  1. Home: the skip link is read first ("Skip to content"); the headings list (VO-U, NVDA H)
     has Home's sections; each create card reads its name and what it does.
  2. Open Docs: the tab strip reads "Open files, tab list", the new tab as selected; "Skip to
     editor" lands on File; File opens a menu read as a menu with its rows; Escape returns to
     File.
  3. Docs ribbon: the ribbon tabs read as tabs with Left/Right; Bold reads as a toggle with its
     state ("not pressed", then "pressed" after Ctrl+B in the text).
  4. Settings: the dialog is announced with its title; Tab stays inside; Escape closes and
     the focus returns to Settings.
  5. Save As from a new document: the dialog's title and the file-name field are read; after
     saving, the toast is announced ("Saved …") without moving the focus.
  6. Sheets: the cell reference and the formula bar are announced; the ribbon is reachable
     with Tab.
  7. Slides: the slide rail reads each slide as a button "Slide n"; Duplicate and Delete are
     reachable after it.
  8. PDF: the pages panel, the bookmarks and the comments can be reached and opened with the
     keyboard.
  9. A long action (Export as PDF): progress is announced, then the result.
  10. Theme and language switches announce their new state.
- Real BYOK CORS check with each provider (needs paid keys).
- Native File System Access save in place in Chrome or Edge.
- Install as a PWA, then open a `.docx` from the OS.
- Desktop bundles install and open files on Windows, macOS and Linux (deb).
- The system's own dialogs start where the app says (desktop.md, Dialog start folder), on each
  system: open a file in folder A; go to folder B in the open dialog and cancel; the next one
  shows A; after Clear all data it shows Documents.
- In Cloudflare, every optional statistics feature (Web Analytics, browser performance
  insights) is off for gladoffice.com and its template and font sites, as the Privacy
  page says ([site-pages.md](site-pages.md)).
