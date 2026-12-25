<!-- SPDX-License-Identifier: Apache-2.0 -->

# Sheets fidelity harness

How faithfully the Sheets editor, and the CLI behind it, read and show real Excel files, fully
automated and without a browser: no human looks at a workbook until the report points at the worst ones. It is a
measuring tool, not a test: it fails nothing and it is not part of CI. Sister of
[`tools/docs-fidelity`](../docs-fidelity/README.md) (Word files and the Docs editor, which needs a
running build); it shares that tool's LibreOffice runner, sampler and run-folder helpers, and the
corpus tools of [`tools/corpus`](../corpus/README.md).

## What it does for each `.xlsx`

1. **Load.** `@gladoffice/xlsx-wasm/engine`, the engine the CLI and the editor read files with (the
   Calamine reader), opens the file in a child process of its own (`engine.mjs`:
   a WebAssembly trap or a runaway recalculation costs one file, and a kill by pid ends it). The
   result says whether it opened, how long it took and how many sheets it has; an error is
   recorded with its class (`failureClass`, `tools/corpus/corpus.mjs`).
2. **Formulas.** Every formula cell is recomputed and compared with the value Excel cached in the file,
   by one of two engines (`--engine`):
   - `univer` (the default) is **the editor's**: Univer's formula engine, headless, with the editor's own
     patches (RATE, the date functions and TEXT, MINIFS and MAXIFS, the criteria cache, the lexer with
     table references as cells, null results and the own row of a formula with one result, `CELL("filename")`, 3D and union references, the Excel fixes of `formula-excel-fixes.ts` and
     the functions of `formula-extra-functions.ts`) and its rules for what the grid shows. The sheets are
     sized as the editor sizes them (at least A1:Z1000), hidden rows are hidden (AGGREGATE and SUBTOTAL
     skip them), FORMULATEXT of a kept cell reads the file's formula, and GETPIVOTDATA reads the file's
     PivotTable parts. `univer-editor.mjs` imports those modules
     from `apps/sheets/src/renderer` and `univer.mjs` bundles them with esbuild (once per run, into the run
     folder; Node cannot load Univer's packages unbundled). A workbook of up to `FORMULA_MODE_MAX_CELLS`
     (50,000) grid cells is recalculated in one forced pass, as the editor does once it has loaded it;
     a larger one shows the file's cached values, so its formulas are not compared (`mode: cached`).
     A formula the editor keeps the value of (a function Univer lacks, an array master with a cached value,
     a range between two table references: `formulaCellKeepsCache`) is installed as that value (`kept`); a result that is an
     error shows the cached value instead (`fallback`, unless it is plain arithmetic's own `#VALUE!`:
     `formula-cached-fallback.ts`). Both show the right value; the grid is wrong only where the
     engine answers a value that differs;
   - `ironcalc` is the CLI's (`recalc_cells` over the whole workbook, the call `gladoffice sheet read`
     makes for a formula without a cached value), with none of the editor's rules.

   The comparison:
   - numbers within a relative tolerance (`--tolerance`, 1e-9), text exact (line breaks
     normalised), logical values, errors by kind;
   - the kind of each cell: `ok`, or `name` (the engine answers `#NAME?`: a function or name it
     lacks), `unparsed` (`#ERROR!`: a formula it cannot read; the example carries its features:
     external reference, structured reference, spill), `error-for-value`, `value-for-error`,
     `error-kind`, `type`, `number`, `text`, `bool`; `kept` and `fallback` (the editor's two ways of
     showing the file's value, above); `no-cache` (the file holds no value),
     `not-returned` (the engine's two known gaps, `CELL("filename")` and `RATE`, answer nothing) and
     `volatile` (the formula calls `NOW`, `TODAY`, `RAND`, `RANDBETWEEN`, `RANDARRAY` or `INFO`) are
     not compared;
   - **root causes.** A formula that names a cell that already differs (`refsOf`, `rootCauses`,
     `score.mjs`) only inherits the difference; the file's `root` counts the others. The formula
     score is the cells that show the right value over those plus the roots (`ok + kept + fallback` over
     the same plus `root`; for `ironcalc` just `ok`): a consequence says nothing new. A `fallback` is a
     root cause too when nothing it names differs (`masked`: a wrong engine answer the editor hides). Formulas whose references the text
     does not spell out (defined names, tables, `INDIRECT`) count as causes. A root cause is blamed
     on the functions that explain it: a `#NAME?` on the missing functions the formula calls,
     a `#ERROR!` or a `#NAME?` without a missing function on none (`unreadable`: counted by what the
     formula holds, another workbook, a table, a spill), any other mismatch on every function it calls;
   - **functions.** The functions a formula calls (`extractFunctionNames` of
     `@gladoffice/sheets-core/formula-functions`, also what the editor uses to keep a cached value)
     are tallied per file as `[cells, mismatching, root causes]` (`maskedFunctions` for the hidden ones).
     With `univer` the functions the engine lacks are those its registry has no executor for (the editor's
     own included). With `ironcalc`, which functions it lacks is asked of the engine itself: each name called in the file is entered as `=NAME()` into a
     blank workbook, and `#NAME?` means it is not implemented (any other answer means it is, a wrong
     argument count answering `#ERROR!`). That list (`formulas.unsupported`) holds whether or not
     an `IFERROR` hides the error, so "files hit" counts every file that calls the function. The
     report sets that list against the functions of Univer's formula engine (`univer.mjs`, read from
     `@univerjs/engine-formula` of `apps/sheets`): the grid computes with Univer, the CLI and the
     recalculation overlay with IronCalc, so a function only IronCalc lacks is a gap of the CLI, and
     one neither has is a gap of the editor.

3. **Displayed text.** The text the grid shows for every value cell: the cell's own number format,
   else its row's, else its column's. With `--engine univer` it is the editor's: Univer's number-format
   pass (`getPatternPreviewIgnoreGeneral` of `@univerjs/sheets-numfmt`) followed by the editor's fixes
   (`fixFormattedValue`, `formatGeneral`, the 1904 shift: `numfmt-fix.ts` over
   `@gladoffice/sheets-core/number-format`), of the value the editor shows (a formula's, after the rules
   above). What depends on the drawn width is not applied: the General digit budget, `####`, the `*` fill;
   nor the conditional formats' number formats. With `--engine ironcalc` it is `displayText` of
   `@gladoffice/sheets-core/display-text` (the grid's formatter, also the CLI's CSV export; the 1904 date
   system shifted), and a formula without a cached value shows IronCalc's text. Against it,
   LibreOffice's CSV export of each sheet with "save cell contents as shown" (`lo.mjs`: its own
   profile, `unshare -rn` when the box allows it, every sheet to its own file, the sheet names read from
   soffice's `Writing sheet NAME -> PATH` lines). Each cell is `exact`, `space` (whitespace only),
   `punct` (the same letters and digits, other signs, separators, brackets, leading zeros or case;
   a logical value LibreOffice writes as 1 or 0), `precision` (General only: the same number
   shortened, as Excel fits it to the column), `epoch` (a date before 1900-03-01, which LibreOffice
   numbers from another day than Excel), `loError` (LibreOffice shows an error where the file holds a
   value: it cannot compute that formula) or `different`; LibreOffice shows a cell we have no value
   for as `missingLo`, we miss one LibreOffice shows as `missingOurs`. The first three are
   cosmetic, the next two LibreOffice's own. Counts are kept per number-format code and per kind of format
   (`date`, `percent`, `currency`, `grouped`, `general`, `text`…), with the first different cell
   of each. A field that is only `###`, the rows beyond `--max-rows`, and the cells of volatile
   formulas (and the cells that inherit their wrong value) are left out.
4. **Print and PDF page count: not measured.** Our side needs the editor's print layout, which
   exists only in a browser; LibreOffice's count alone says nothing.

**Output.** One JSON line per file in `<out>/results.jsonl` (path, manifest flags, load,
formulas, text, timings, errors), then `summary.md` and `summary.json`: overall; the functions the
engine lacks, ranked by the files that call them; the supported functions whose results differ,
ranked by files with a root-cause mismatch; the number formats that show differently from
LibreOffice; the load errors; groups by feature flag, writing application and source; the worst
files for formulas and for text; the slowest files.

## Excel's own PDFs

The harness compares values, not layout, and does not use them yet. Excel itself has made a PDF
of 4,170 of the corpus's 4,242 `.xlsx` files (2026-12-06, Office 2024 16.0.17932): the set
`office-pdf/office-2024-16.0.17932` (`fixtures/corpus/office-pdf/` after `bun run corpus:fetch --from
../fixtures-local/office-corpus --no-download`; `tools/office-ref/README.md`, and the failures by
kind in `tools/docs-fidelity/README.md`, Office's own PDFs of the whole corpus). They are what
Excel prints: the page setup, page breaks, print areas, headers and footers, charts and pictures as
Excel lays them out, the whole workbook. `manifest.tsv` of the set maps a corpus path
(`xlsx/…`, `other/xlsx/…`) to its PDF, its `status` (`ok`, `failed`, `timeout`, `manual`), `pages`
(the sum of `PageSetup.Pages.Count`, which can differ from the PDF) and `pdfPages` (the PDF's own
count; 0 for a workbook with nothing to print, whose PDF has no page). `readWordReference` of
`tools/docs-fidelity/word-ref.mjs` reads it by path (`pdfFor('xlsx/…')`); only `ok` rows count.
No harness change is needed to use them: a page-count or print-layout comparison would read the
manifest and `pdftotext` / `pdftoppm` the PDFs. Limits: 72 workbooks have no script PDF (52 that
Excel refuses to open with alerts off, 14 timeouts of huge data workbooks, 3 not valid files, 1
invalid print title and 2 blocking dialogs); 8 of the 14 timeouts have a PDF exported by hand that
may hold only the active sheet (`manual`, not `ok`); and Excel may have repaired a file silently
before printing it.

## Run

Needs the editor's dependencies installed (`bun install`: `--engine univer` bundles `apps/sheets` modules and
Univer with esbuild), the xlsx wasm build (`bun run build:wasm`, or `packages/xlsx-wasm/generated/` copied from a
checkout that has it), `soffice` on `PATH`, Node 22.18 or later (the harness imports the TypeScript
of `@gladoffice/sheets-core` as Node runs it), and the corpus (`bun run corpus:fetch`, or
`bun run corpus:fetch --from <a checkout's fixtures/corpus>` for hard links; the manifest is
`fixtures/corpus/MANIFEST.tsv`). The harness never builds or starts a server.

```bash
export TMPDIR=~/.cache/gladoffice-e2e-tmp      # the harness sets this itself when unset

# a stratified sample of 500 high-confidence Excel files, every feature flag represented,
# with the editor's engine (the default); --engine ironcalc is the CLI's
nice -n 10 node tools/sheets-fidelity/run.mjs --sample 500 --seed 1 --workers 2 --out s500
nice -n 10 node tools/sheets-fidelity/run.mjs --engine ironcalc --sample 500 --seed 1 --workers 2 --out s500-cli

# every high-confidence Excel .xlsx of the manifest (2,853 files)
nice -n 10 node tools/sheets-fidelity/run.mjs --workers 2 --out full

# a few named files, a feature, a quick look
node tools/sheets-fidelity/run.mjs --out try a.xlsx b.xlsx
node tools/sheets-fidelity/run.mjs --flag sharedFormula --limit 20 --out sf

# the report again (it is written at the end of every run; a run name or a path)
node tools/sheets-fidelity/report.mjs s500 --worst 50
```

`FIDELITY_EXAMPLES=N` keeps up to N example cells per file in `results.jsonl` (default 12), for a
look at every mismatch of a few files.

Run folders are under `../tmp/sheets-fidelity` next to the main checkout (`FIDELITY_TMP` moves
them). `--help` lists every option. The ones that matter: `--engine univer|ironcalc` (what recomputes
the formulas and formats the text: the editor's or the CLI's), `--manifest` (another corpus),
`--confidence high|medium|any` and `--application excel|any|<name>` (default: high confidence,
Microsoft's own Excel, whose cached values are Excel's), `--workers N` (files at a time, each an engine
process and a soffice), `--timeout S` (per file, default 180), `--max-rows N` (rows per sheet whose
text is compared, default 20,000; every formula is compared), `--no-lo` (formulas and load only, no
soffice), `--keep-work`, `--nice N` (default 10: the run and every child it starts run niced).

- **Resumable.** A file already in `results.jsonl` is skipped, so the same command carries on after
  a stop (Ctrl-C kills the children too); `--retry-errors` runs the failed ones again. The sample
  is deterministic for a manifest and a seed. `progress.txt` names the file in work
  (`tools/corpus/corpus.mjs`, `CORPUS_PROGRESS`).
- **Per-file time bound.** A file that takes longer than `--timeout` is recorded as a `timeout`
  error; its engine child and its soffice are killed (the process group, by pid) and the run goes on.
  The engine child (`host.mjs`) serves up to 40 workbooks and is replaced after a kill, a crash or 2.5 GB.
- **Time.** Measured on this box with other jobs running (load 13 to 66), two workers, niced.
  `--engine ironcalc`: the 500 sample took 9.5 minutes (median 1.2 s a file, 90th percentile 1.9 s),
  and a workbook that IronCalc evaluates slowly costs `--timeout` (one at 120 s). `--engine univer`:
  median 2.5 s a file, 90th percentile 5.9 s, of which the engine child takes 70 ms (one long-lived
  child per worker keeps the 19 MB bundle loaded) and soffice 2.4 s; the 2,853 files of the full run
  took about 75 minutes, 500 files about 18. A file that hits the bound costs `--timeout` (soffice
  six times, the engine twice in 2,853).
- **Memory.** The run process keeps the text comparison of one sheet at a time, and a 2-million-cell
  sheet needs a few GB: a full run needs `node --max-old-space-size=12288 tools/sheets-fidelity/run.mjs …`
  (the default heap ran out once, and the same command resumes).
- **Load.** Each file is one niced node process and one niced soffice. With `--workers 2` that is up to
  four busy processes; mind the box. soffice runs without network, in its own profile under the run
  folder.
- **Sampling.** `--sample N` puts each file in the stratum of its rarest flag, leaving out the flags
  that say how a file was written or looks rather than what it computes or shows (`fileVersion`,
  `sharedStrings`, `charts`, `merges`, `condFmt`…: `NEUTRAL_FLAGS` in `select.mjs`), and shares N
  among the strata as evenly as their sizes allow: a rare feature (`date1904`, `cjk`, `arrayFormula`)
  is in whole, a common one is capped. The selection is `selection.json` in the run folder.

## Reading the numbers

- The reference for the text is LibreOffice, not Excel. Where the two disagree, the cell's raw value
  and format are in the example: a `General` number LibreOffice prints with 15 digits and Excel
  shortens is `precision`, not a finding; a date format LibreOffice shows in its own locale is.
  LibreOffice rebuilds pivot tables, so a pivot's labels and totals differ whatever we do.
  LibreOffice also recalculates some files on load, so its text for a formula can differ from the
  cached value we show.
- Our text is the grid's formatter, `@gladoffice/sheets-core/number-format` (numfmt with the
  Excel corrections the grid applies). Only the grid's width rules (`*x` fill, General shrunk to
  the column, `####`) need a column and are not applied here.
- The editor keeps the file's cached value for a formula the engine cannot compute
  (`univer-sync/formula-cache.ts`), so a missing function shows up in the grid only when an input
  changes, in a CLI `sheet apply`, or in a file that has no cached value (`kept`, `fallback`).
- What the editor does on open is modelled as its formula mode does it: a workbook of up to 50,000
  grid cells is recalculated by Univer once, a larger one (the editor's closure mode) shows cached
  values and recalculates through IronCalc only after an edit, which `--engine univer` does not
  measure; the tables, the conditional formats' number formats, pictures and charts are not loaded
  into Univer, so a formula over a table's structured references is a defined-name-like case at best.
- IronCalc knows only the 1900 date system: the `date1904` group's formulas that call date
  functions mismatch by construction.
- A workbook the engine refuses whole (`Formula engine import failed: …`, for example array
  formulas) has no formula result; its error is in `overall.engineRefusals`.

## Result line

```json
{
  "id": "…",
  "path": "xlsx/…",
  "sha256": "…",
  "source": "…",
  "application": "…",
  "appVersion": "…",
  "size": 0,
  "flags": ["formulas"],
  "confidence": "high",
  "load": {
    "ok": true,
    "ms": 138,
    "sheets": 7,
    "chartSheets": 0,
    "hiddenSheets": 0,
    "cells": 1704,
    "date1904": false
  },
  "formulas": {
    "total": 104,
    "compared": 104,
    "ok": 100,
    "mismatch": 4,
    "root": 3,
    "inherited": 1,
    "byKind": { "ok": 100, "name": 3, "number": 1 },
    "rootByKind": { "name": 3 },
    "functions": { "SUM": [8, 0, 0], "FILTER": [3, 3, 3] },
    "unsupported": ["FILTER"],
    "examples": [
      {
        "sheet": "…",
        "cell": "B2",
        "kind": "name",
        "formula": "…",
        "expected": "…",
        "ours": "#NAME?"
      }
    ]
  },
  "text": {
    "cells": 0,
    "exact": 0,
    "space": 0,
    "punct": 0,
    "precision": 0,
    "epoch": 0,
    "loError": 0,
    "different": 0,
    "missingLo": 0,
    "missingOurs": 0,
    "skipped": 0,
    "sheetsCompared": 0,
    "sheetsMissing": 0,
    "formats": [
      { "code": "0.0%", "kind": "percent", "cells": 0, "exact": 0, "different": 0, "example": {} }
    ],
    "examples": []
  },
  "ms": { "engine": 0, "lo": 0, "engine.read": 0, "engine.recalc": 0, "compare": 0, "total": 0 },
  "errors": [{ "stage": "open|read|recalc|compare|engine|lo|text|timeout|run", "message": "…" }]
}
```

## Tests

`node --test tools/sheets-fidelity/tests/*.test.mjs` (the comparison, the references and root
causes, the text classes, the CSV reader, the sampling and the report; part of `test:web:unit`). The
engine child and soffice have no unit test: smoke them with `--limit 3`.
