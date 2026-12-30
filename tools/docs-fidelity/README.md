<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs fidelity harness

How faithfully the Docs editor shows real Word files, measured against LibreOffice, fully
automated: no human looks at a page until the report points at the worst ones. It is a
measuring tool, not a test: it fails nothing and it is not part of CI. Run it against a
built web app after a layout change, or over a corpus before a release.

## What it does for each `.docx`

1. **Reference.** `soffice --headless --convert-to pdf` (its own profile under the run folder,
   no network: `unshare -rn` when the box allows it), `pdftoppm` turns the first pages into
   PNGs at 96 dpi, `pdftotext -bbox` lists the words with their places. Both sides are set up
   to show the same thing (see Fonts and Tracked changes below), and the file's own Word page
   count is read for a third reference (Word pages).
2. **Ours.** Headless Chromium (Playwright) opens the file in the Docs editor of a running
   build through the Home button's file chooser, waits until the pagination holds still
   (document height, page turns, page count, fonts and pictures unchanged for 1.5 s), then
   scrolls to every page and clips it out of the editor's canvas (`ours.mjs` says how the editor
   lays pages out: one `.page-wrap`, a `.page-gap` between pages). Pages are taken at the
   editor's own 100 % zoom, 96 dpi, so the two pictures have the same scale. The words come
   from the DOM (`Range` rects), with their page and their place on it. In a document whose
   pages differ in width the first page is clipped to its own sheet (`.page-sheet`), not to
   the widest page, and a file with a password to modify is opened read-only, as Word prints it.
3. **Scores** (`score.mjs`, no third-party dependency: PNGs are read with `node:zlib`):
   - page count, ours (the status bar's) against LibreOffice's and against Word's own (see
     Word pages);
   - per page `layout` (where the ink is: the page in 16 px cells, each cell's ink density
     smoothed over its neighbours, the two maps compared as sum of minima over sum of maxima;
     the same lines, paragraphs, tables and pictures in the same places score near 1, content
     in other places or missing near 0, and another font costs little), `ssim` (8x8 windows
     over the whole page; a white page scores high whatever its text does and thin strokes make
     it harsh), `inkF1` (ink within 4 px of the other page's ink, precision and recall);
   - a tinted paper (a page colour one side shows and the other does not) is made white
     before scoring and reported as `paper` on the page, so one colour does not decide a file;
   - per file `score` = the mean `layout` over the compared pages, a page that exists on one
     side only counting 0, plus the means of the others and `worstPage`;
   - words: ours and LibreOffice's word lists are aligned (common ends, patience diff,
     longest common subsequence for small gaps); `recall` is the share of LibreOffice's words
     found in ours, `samePage` the share of those on the same page, `dx` and `dy` the median
     and 90th percentile distance in px between matched words on the same page (the left edge
     and the vertical centre, from the page's top left corner).
4. **Output.** One JSON line per file in `<out>/results.jsonl` (path, manifest flags, scores,
   per-page scores, timings, errors), then `summary.md` and `summary.json` (overall, and
   grouped by feature flag, source and Office version, lowest score first), and `worst.html`
   (the worst files with LibreOffice, ours and the difference side by side for the worst page,
   and the files whose page counts differ most).

## Fonts

This box has no Carlito or Caladea. Left to itself LibreOffice sets Calibri, Aptos and Cambria
text in whatever serif or sans fontconfig finds (Noto Serif, Noto Sans), while the editor draws
them in the bundled Carlito GO and Caladea: the two sides would differ on four files in five and
about half of the page-count differences would be the reference's. So soffice, and only soffice,
runs with `FONTCONFIG_FILE=<out>/fontconfig/fonts.conf` (`fonts.mjs`, written at the start of
every run): the system configuration, plus links to the TrueType files the editor serves
(`packages/ui/src/fonts`: Carlito GO, Caladea, Liberation Sans, Serif and Mono), plus an alias
for each Office name the editor draws in one of them (Calibri, Calibri Light, Carlito and every
Aptos cut to Carlito GO; Cambria to Caladea; Arial and Helvetica, Times New Roman and Times,
Courier New and Courier to Liberation). The files are the editor's own, so both sides use
identical metrics. Nothing is installed and no other process sees the file.

- The run checks the file with `fc-match` before it starts and stops when an Office name does
  not get its face. Each result's `loFonts` is the list of fonts `pdffonts` finds in the
  reference PDF, and the summary tallies them: a `NotoSerif` there is a fallback that is left.
- The editor draws Aptos at 106.5 % of Carlito's width and fontconfig cannot do that for
  LibreOffice, so Aptos files keep a small width difference. Fonts without a pair (Georgia,
  Tahoma, Verdana, Consolas, CJK) are still substituted differently by the two sides.
- `tests/fonts.test.mjs` keeps the alias list in step with `packages/fonts/src/metric-compatible.ts`.

Headless Chromium on Linux can round glyph advances to whole pixels under full font hinting.
In `test_segfault_while_save`, this makes “What did Timbuktu have to offer geographically”
331 px wide in Carlito Bold at 16 px. The TrueType advances measured with ImageMagick give
318.5 px, and Word's PDF gives 318.4 px in Calibri Bold at 12 pt. With hinting disabled,
Chromium measures 316.3 px and fits the following `to` on the same line, as Word does.

Use `--font-hinting full` (the default) to compare with historical runs. Use
`--font-hinting none` to investigate line wraps and pagination with fractional advances,
as on Windows and macOS browsers and the desktop app's webviews. For a comparison, give
each mode its own `--out` directory so resuming a run does not skip files already measured
in the other mode. Each result records `fontHinting`; the summary header shows the modes
recorded in the results.

## Tracked changes

The editor opens a file that has tracked changes in Simple Markup (deleted text hidden, like Word),
while LibreOffice prints all markup (deleted text struck through, in the flow). The editor's
All Markup does not help: in the print view it moves deletions to margin balloons and out of the
flow too. So the reference is made to show the same view as the editor: for a file that has
tracked deletions or moves (`w:del`, `w:moveFrom`, in the body, headers, footers or notes) the
harness converts a copy of it, in `<out>/work/<file>/src`, whose `settings.xml` says
`<w:revisionView w:insDel="0"/>` (Word's "do not show insertions and deletions"). LibreOffice
reads that as hidden changes: deleted text leaves the flow, inserted text stays as ordinary text.
The corpus file is never changed. A file with no `settings.xml` is converted as it is. The result
has `loDeletionsHidden: true` for such a file.

## Word pages

`wordPages` is Word's own page count, from the first of two sources (`wordSource` says which):

1. `baseline`: the pagination corpus's `apps/docs/tests/pagination-corpus/baseline-word.json`
   (measured in Word), by file name;
2. `markers`: the number of `w:lastRenderedPageBreak` in `word/document.xml` plus one. Word writes
   one at every page turn it drew when it saved the file, so this is the page count of the last
   save. It is used only when `docProps/app.xml` names Word and the file has at least one marker
   (a file with none may be one page long or may never have been drawn by Word). It is a lower
   bound where Word writes no marker (a page begun inside a field, an empty page) and stale when
   another program changed the file after Word saved it. The copy of a markup in an
   `mc:Fallback` is not counted twice.

The report shows it as the "Word pages" column (the files that have all three counts), "ours =
Word" and "LO = Word" in every group table, `pages LO / ours / Word` in the worst-files table, and
a paragraph on the page counts against Word's. Where ours and LibreOffice disagree, Word's count
says which one is right.

## Word reference kit

Page counts and layout are Word's to define, and LibreOffice only approximates them. `word-ref/`
makes Word's own PDFs of corpus files: `word-ref/make-kit.mjs build` writes a folder with the
files and a supervised PowerShell converter (`convert.ps1`) for a Windows machine with Microsoft
Word, and `make-kit.mjs import` brings the finished `out\` back as
`fixtures/corpus/word-pdf/word-<office>-<build>/` (`manifest.tsv`, the PDFs, `log.tsv`, `env.txt`).
The default sample is this harness's own (`--sample 500 --seed 1`). The README there has the Windows
steps, what the script does and does not touch, the `print` fallback (a PDF Word printed instead of
exporting keeps the layout but has no links, bookmarks or tags), and what went wrong on the first
run. The first batch (`word-2024-16.0.17932`, 500 files, 5 printed) is in the master corpus copy.
The whole corpus, Word and Excel, came later from `tools/office-ref/` (Office's own PDFs of the
whole corpus, below).

## Word reference in the scores

Word's own PDFs are the reference wherever they exist (`word-ref.mjs`). The folders are
`--word-pdfs DIR` (several, separated by the platform's path delimiter), else
`DOCS_FIDELITY_WORD_PDFS`, else the newest `fixtures/corpus/office-pdf/office-<version>/` and the
newest `fixtures/corpus/word-pdf/word-<version>/` of the checkout (git-ignored, brought by the
corpus fetch); the first folder that has a PDF of a file wins, so the full Office set (below) is
preferred and the 500-file Word kit set fills the files it lacks. `--word-pdfs none` compares
against LibreOffice only. A Word kit folder holds
`manifest.tsv` (`id`, `path` as in the corpus manifest, …, `pdf`), the PDFs and
`log.tsv` (beside the manifest or in an `out/` folder) (`id`, `status`, `seconds`, `pages`, `word_version`, `error`, `method`; the last row of
an id wins); an Office export folder holds a `manifest.tsv` with `path`, `status`, `pages`, `pdf`
and no log (the next section). Both are Word's `ExportAsFixedFormat` batch on Windows (no markup, so tracked
changes show as accepted, like the editor's Simple Markup). For a file Word converted, its PDF
replaces LibreOffice's: the pictures, the words and `loPages` are Word's, `wordPages` is the PDF's
page count (`wordSource: pdf`) and `ref: word` marks the line. A file Word printed instead
(`method` print, Microsoft Print to PDF: the layout holds, the text encoding may not) is marked
`refPrinted` and its words are not compared. Other files fall back to LibreOffice.

Word draws with the fonts of the Windows it ran on (its `fonts-families.txt`); a document font
that Windows lacked (Aptos, a cloud font, was not installed for the 2026-11-25 batch) is
Word's own substitute there, so compare such files with care.

## Office's own PDFs of the whole corpus

On 2026-12-06 Word and Excel (Microsoft Office ProPlus 2024, 16.0.17932, Windows 11) turned every
file of the corpus into a PDF: 9,957 files (5,715 `.docx`, 4,242 `.xlsx`), 9,663 PDFs (97 %).
The set is `office-2024-16.0.17932`: the PDFs, `results.csv` and `results.json`, a
`manifest.tsv` (corpus `path`, `sha256`, `kind`, `status`, `pages`, `pdf`, `note`, `pdfPages`),
the owner's notes and the run logs. The master copy is
`../fixtures-local/office-corpus/office-pdf/office-2024-16.0.17932/` (3.2 GB, 9,698 files) beside
the main checkout; `bun run corpus:fetch --from ../fixtures-local/office-corpus --no-download`
hard-links it into `fixtures/corpus/office-pdf/`. The Windows summaries and the first checks
(repair prompts, font embedding, pixel art) are in `../keep/windows-checks-20261206/`. The PDFs
cannot be re-made without Windows and Office, so both copies stay. How it was made, how to run it
again and what the scripts touch: `tools/office-ref/README.md`.

- **What it is.** The default Office settings, no markup (tracked changes show as accepted: of
  the 44 files of the Word kit set with insertions or deletions, 41 give the same text in both
  sets, word for word, and the other three have as many words), the corpus file opened
  read-only with alerts off, macros off. Alerts off
  means Word or Excel may have repaired a file silently and exported the repaired one: such a
  file counts as `ok`.
- **Agreement with the Word kit set** (`word-2024-16.0.17932`, another Windows machine, same
  build): of the 495 files both exported, 491 have the same page count, three differ by one page
  (`HC002-Hebrew-01`, `testWORD_formattingFlipUnderlineOrder`, `tdf134685`). The five files that
  set printed because Word could not export them (`test_ole_object`, `WordWithAttachments`,
  `EmbeddedPDF`, `theme-preservation`, `tdf135660`) fail here too, and `imagedata_without_rid`
  timed out here; the fallback to the Word kit set covers those six.
- **Failures: 294 of 9,957, all re-run one at a time and failed the same way**, so none is due
  to the parallel run. `results.csv` has every note; `manifest.tsv` `status` is `failed`, or
  `timeout` (7) or `manual` (8) for the 15 below.
  - **Word, 222.** 116 "The file appears to be corrupted." (the files made corrupt on purpose
    by the suites they come from); 65 "Word experienced an error trying to open the file."; **36
    "The export failed due to an unexpected error.": Word opens the file and its PDF export
    fails** (MathType, artistic effects, embedded workbooks, OLE objects and the like; the most
    interesting for the editor, since Word accepts the file and some content breaks its PDF
    writer); 3 "Command failed" (`rw-10`, `rw-11`, `rw-13`, the one-document-many-parts files);
    1 "The document could not be prepared for exporting." (`tdf135413`); 1 timeout.
  - **Excel, 72.** 52 "Unable to get the Open property of the Workbooks class" (Excel refuses
    to open the file; with alerts off the reason is hidden: open a few with alerts on, see
    `office-ref/prompt-check.ps1`); 14 timeouts; 3 "file format is not valid" (`xlsx-corrupted`,
    `54764-2`, `sec36jj.bomb-rels`); 1 "Print titles must be contiguous and complete rows or
    columns." (`InvalidPrintTitles2`); 1 "Large Operation" dialog (`FilterByCF`); 1 **Save As**
    dialog that Excel shows while exporting (`tdf81396`; nothing was saved).
  - **The 15 timeouts (180 s) are performance cases, not compatibility failures.** The owner
    opened each by hand: all open in Word or Excel; they are huge (data workbooks of 40 to 300 MB
    of sheet XML) and Office needs very long to make a PDF. He exported 8 by hand into
    `manual-timeouts/` (status `manual`: several are only the active sheet, so the harnesses do
    not use them); 7 could not be exported in reasonable time (`4e810e8cda2b-imagedata_without_rid`
    and six workbooks, `datadotgov_ais21`, `_ais22`, `_ais23`, `_ais13`, `_main` and
    `testRecordSizeExceeded`): there is no Office PDF of them.
- **Excel.** `pdfFor('xlsx/…')` of `readWordReference` gives Excel's PDF of a workbook, the page
  count, and the sheets laid out the way Excel prints them; `tools/sheets-fidelity/README.md` says
  how that can serve. `pages` in the manifest is Office's own count: Word's equals the PDF's
  (`pdfPages`) in all 5,493 files; Excel's is the sum of `PageSetup.Pages.Count`, which differs
  from the PDF's count in 103 of 4,170 workbooks (use `pdfPages`), and 216 workbooks have a PDF
  with no page at all (nothing to print; `pdfPages` 0).

## Run

Needs a running build of the web app (the production preview at `http://127.0.0.1:4179/`
by default; the harness never builds or starts a server), `soffice`, `pdftoppm`, `pdftotext`,
`pdfinfo`, `pdffonts`, `fc-match` and `ffmpeg` (the side-by-side pictures only) on `PATH`, and the
corpus (`../fixtures-local/office-corpus` next to the main checkout, with its `MANIFEST.tsv`).
`--manifest` can point at another one, e.g. `fixtures/corpus/MANIFEST.tsv` of a worktree.
Setting `FIDELITY_TMP` or `DOCS_FIDELITY_TMP` also sets the default manifest to
`office-corpus/MANIFEST.tsv` under that directory.

```bash
export TMPDIR=~/.cache/gladoffice-e2e-tmp      # the harness sets this itself when unset

# a stratified sample of 500 high-confidence files, every feature flag represented
node tools/docs-fidelity/run.mjs --sample 500 --seed 1 --out s500

# every high-confidence .docx of the manifest
node tools/docs-fidelity/run.mjs --out full

# a few named files, a feature, a quick look
node tools/docs-fidelity/run.mjs --out try a.docx b.docx
node tools/docs-fidelity/run.mjs --flag footnotes --limit 20 --out fn

# the report again (it is written at the end of every run; a run name or a path)
node tools/docs-fidelity/report.mjs s500 --worst 60
```

`--help` lists every option. The ones that matter: `--url` (another build), `--workers N`
(files at a time, each with its own Chromium; default 1), `--timeout S` (per file, default
240), `--max-pages N` (pages compared per file, default 30; more are counted only),
`--font-hinting full|none` (Chromium's font hinting, default `full`),
`--confidence high|medium|any`, `--images worst|all|none`, `--keep-work` (also keeps
`ours-words.json`, our words with their page, and `page-debug.json`, the editor's
`window.__pageDebug`, to find the first page where a long file parts from Word's), `--nice N`
(default 10: the run and every child it starts, soffice and Chromium included, run niced).

- **Resumable.** A file already in `results.jsonl` is skipped, so the same command carries on
  after a stop (Ctrl-C kills the children too); `--retry-errors` runs the failed ones again. The
  sample is deterministic for a manifest and a seed. `progress.txt` names the file in work
  (`tools/corpus/corpus.mjs`, `CORPUS_PROGRESS`).
- **Per-file time bound.** A file that takes longer than `--timeout` is recorded as a
  `timeout` error, its soffice and its Chromium are killed and the run goes on.
- **A broken build fails per file, never the run.** A Home page that shows the shell's crash panel
  ("This part of GladOffice stopped working"), no Open button, or no page at all fails its file at
  once with an `ours` error that says so (`the Home page stopped working: <the panel's message>`,
  marked `home: true`) instead of waiting out the timeout. Five such files in a row end the run
  with a message (the rest would fail the same way); fix the build and run the same command with
  `--retry-errors`. A browser call that rejects after its file has failed is logged and ignored.
- **Load.** One browser, niced, by default; every file gets a fresh browser context (nothing
  carries over) and requests outside the app's origin are blocked and counted
  (`blockedRequests`). With `--workers 2` or more, mind the box.
- **Time.** Per file, measured on this box with other jobs running: 9 to 16 s at a load of 12,
  20 to 40 s at a load of 20 to 36. The editor's open takes 7 to 14 s of it, soffice 3 to 11 s,
  waiting for the layout to settle 1.5 to 2.6 s, the page pictures about 1 s a page, the scores
  1 to 4 s. So the 500 sample takes 1.5 to 3 hours with one worker and the 3,204 high-confidence
  files 9 to 18 hours; every extra worker is another Chromium and another soffice.
- **Sampling.** `--sample N` puts each file in the stratum of its rarest layout flag
  (`rsid`, `paraId`, `customXml`, `commentsExt`, `glossary` and `embeddings` say how a file was
  written, not what its pages hold, so they pick none) and shares N among the strata as
  evenly as their sizes allow: a rare feature (ruby, drop caps, line numbers) is in whole, a
  common one is capped. The selection is `selection.json` in the run folder.

## Result line

```json
{
  "id": "…",
  "path": "docx/…",
  "sha256": "…",
  "source": "…",
  "application": "…",
  "appVersion": "…",
  "size": 0,
  "flags": ["tables"],
  "confidence": "high",
  "fontHinting": "full",
  "wordPages": 3,
  "wordSource": "baseline|markers",
  "loDeletionsHidden": true,
  "loFonts": ["CarlitoGO", "CarlitoGO-Bold"],
  "loPages": 4,
  "ourPages": 4,
  "compared": 4,
  "score": 0.83,
  "ssim": 0.9,
  "inkF1": 0.8,
  "worstPage": 2,
  "pages": [{ "n": 1, "ssim": 0.9, "layout": 0.8, "inkF1": 0.8 }],
  "text": {
    "loWords": 0,
    "ourWords": 0,
    "matched": 0,
    "recall": 0.9,
    "samePage": 0.95,
    "dxMed": 2,
    "dxP90": 9,
    "dyMed": 3,
    "dyP90": 20
  },
  "zoom": 1,
  "settled": true,
  "image": "images/….jpg",
  "imagePage": 2,
  "ms": { "lo": 0, "open": 0, "settle": 0, "capture": 0, "score": 0, "total": 0 },
  "errors": [{ "stage": "lo|ours|score|timeout|run", "message": "…" }]
}
```

A file whose zoom is not 100 % is captured at its zoom and the page is resized to LibreOffice's
(`zoom` says so). A file that fails on one side keeps what the other side gave (`loPages` or `ourPages`) and has
no `score`. `pageFrames` is set when the page turns in the canvas disagree with the status
bar's count.

## Reading the numbers

- Fonts decide much of the score: a document set in a font that LibreOffice and the editor
  substitute differently scores low on every page. The Office faces are the same on both sides
  (Fonts above); fonts without a pair are not. Read `worst.html` before reading the
  flag table, and compare flags with each other rather than with 1.
- Page count, `recall` and `samePage` are the least font-sensitive; `dy` shows where a page
  drifts. The files with equal page counts and a low score are the ones to look at.
- The reference is LibreOffice, not Word. Where a file has Word pages (`wordPages`), they are
  the third opinion: where ours and LibreOffice disagree, Word is right.

## Printed text

`print-text.mjs` asks one question of each file: is every word on a printed page, once? It
opens the print preview, whose sheets Print and Export PDF write, and compares the words to be
seen on the sheets with the words of the document (body, table cells, text boxes; footnotes by
their number). It needs no soffice, takes the same selection options, and is resumable.

```bash
node tools/docs-fidelity/print-text.mjs --out print-text --sample 300
```

`results.jsonl` has a line per file, `summary.json` the files with a finding:

- `missing`: words on no sheet, with the sheet of the last word before them (`after`);
- `cut`: words shown to less than three quarters of their height, or without one of their lines;
- `doubled`: words, or lines of a word, on two sheets (a table's repeated header rows are left out);
- `notes` and `notesPrinted`: the footnote references and the footnotes at the page feet.

East Asian text has no spaces, so each of its characters counts as a word. The words are read from
the editor's canvas, not from the file: what the canvas hides is never missed.

The reader is `printed-text.mjs`; `e2e/web/docs-print-text.spec.ts` runs it over small
documents.

## Tests

`node --test tools/docs-fidelity/tests/*.test.mjs` (the scoring, the alignment, the sampling,
the report, the fonts, the launch options, the `.docx` reading, the open's failures, the Word
reference kit and the reference folders; part of `test:web:unit`), and
`node --test tools/office-ref/tests/manifest.test.mjs` (the Office export set's manifest).
The browser and soffice parts have no unit test beyond that: smoke them with `--limit 3`.
