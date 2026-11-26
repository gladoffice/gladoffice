<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/gladsheet

The `.gladsheet` codec: an Excel package as git-friendly text and back. Every worksheet is one
`.gst` text file with one line per non-empty cell under a row block with a stable id (the row
number is the position); every cell format is a file named by its content; the defined names
are one line each; every other part is canonical XML; binaries are stored by hash. No counters,
no cached results, no save times. Layout marks record what a save did to the rows of a sheet,
so `checkGladsheet` can name what a plain git merge cannot see. A codec at the package
boundary: xlsx bytes in, entries out, and back. It reads and writes OOXML itself and calls no
engine. A core package (no browser globals, no UI).

## API

Two exports: `.` (`src/index.ts`), and `./sniff` (`src/sniff.ts`: `isGladsheetZip` and
`GLADSHEET_MIMETYPE` only, without the codec). Everything is synchronous.

- `xlsxToGladsheet(xlsx, { previous?, name?, reviewed?, cache? }): GladsheetFiles`.
  `previous` is what the file held before this save: sheets keep their ids (by name, then by
  position), rows keep theirs (longest common subsequence of their content, then similarity
  in order), style files are never removed, and layout marks are written. `reviewed`: a person
  checked the review issues; the marks the check reports collapse. `cache` writes
  `cache/<sid>.tsv` from the xlsx's cached values.
- `gladsheetToXlsx(files): Uint8Array`: a valid xlsx (counters allocated, `fullCalcOnLoad`
  set, cached values only from `cache/`); throws `GladsheetError` with the entry and line.
- `packGladsheet(files)` / `unpackGladsheet(zip)`: the ZIP form (stored `mimetype` first,
  sorted entries, dated 1980-01-01; reading is capped by `@gladoffice/zip-gate`'s limits).
- `isGladsheetZip(bytes)`, `GLADSHEET_MIMETYPE` (`application/vnd.gladoffice.spreadsheet+zip`).
- `checkGladsheet(files): GladsheetIssue[]`: `{ code, severity: 'error' | 'warning' |
'review', path, line?, message, sheet?, cells? }`; `cells` are A1 references
  (`Summary!B2`, `Orders!7:8`), names or lines, for a notice. A save that moves a sheet's rows
  and writes references into it marks those cells too, so after a merge of two moves the check
  names the exact formulas that may be a row off. Text entries read as LF whatever their line
  ends. `hasNewerMinor(files)`: the file is of a newer `minor` than this reader's (it opens
  with unknown envelope fields ignored, and is read-only: a `newer-minor` warning).
- `gladsheetSchema(id)` (`src/schema.ts`): the JSON Schema of `workbook.json`, from the table
  of `src/fields.ts` (no imports, so the site build loads it), published by
  `apps/web/config/site-meta.ts`.
- `GladsheetError` (`code`, `path`, `line`, `detail`), `GladsheetErrorCode`, `GLADSHEET_SCHEMA`,
  `GLADSHEET_MINOR`, `GladsheetFiles` (`Map<string, Uint8Array>` by entry path, the same for
  both forms).

## Layout

- `src/encode.ts`, `decode.ts`: the two directions. `read-xlsx.ts` reads an xlsx into the
  model (`model.ts`); `write-xlsx.ts` writes it back; `files.ts` turns the model into entries
  and reads them back strictly.
- `src/gst.ts`: the sheet file (writer and strict reader); `styles.ts`: content-named cell
  formats and the style tables; `formula.ts`: shared-formula expansion, near-relative
  references, positional references; `a1.ts`: addresses.
- `src/carry.ts`: ids from the previous files (LCS, similarity); `ids.ts`: the id alphabet.
- `src/marks.ts`: layout marks (writing, reading); `check.ts`: `checkGladsheet`.
- `src/workbook.ts` (workbook.json, strict; a newer minor opens with unknown fields ignored),
  `fields.ts` (its table and `GLADSHEET_SCHEMA`, `GLADSHEET_MINOR`), `schema.ts`, `container.ts`, `sniff.ts`, `errors.ts`, `xml.ts`
  (`@gladoffice/gladformat`'s XML with GladsheetErrors).
- `tests/compare.ts`: an independent reading of an xlsx (cells, formats, names, parts) that a
  round trip must keep; `book.ts`: small workbooks written as XML; `git.ts`: a plain git merge
  in a temporary repository; `corpus.ts`, `samples.ts`: helpers.
- `tools/excel-corpus.ts`: the Excel corpus sweep,
  `bun packages/gladsheet/tools/excel-corpus.ts [corpus dir] [--all] [--limit N] [--timeout s] [--out file]`
  (`confidence=high` xlsx of its `MANIFEST.tsv`; a table per feature flag; each file in a
  worker with a time limit).

## Test

`bun run --filter @gladoffice/gladsheet test` and `bun run --filter @gladoffice/gladsheet
typecheck`: every repo sample xlsx round-trips (an independent reading equal, the files a
fixed point), determinism, the two forms, a one-cell edit and an inserted row, row ids,
refusals, near-relative formulas and a fuzz of them, layout marks through real `git merge`
(skipped without `git`), the format page's examples and tables. The merges through the real
engine are in `packages/cli/tests/gladsheet-merge.test.ts`.

## Rules

- Never drop content: what the text does not model is verbatim XML (`#x` lines, `parts/`), and
  a sheet the codec cannot read rides as one raw part (`#raw`).
- A formula is written relative only when decoding gives its text back.
- The same xlsx gives the same bytes: no clock, ids derived on a first import, fixed order.
- Untrusted input: every ZIP is read through the capped reader; malformed XML is a
  `GladsheetError`, never a hang.
- No git configuration, merge driver or textconv: the check reads only the files.

## Spec

[docs/spec/gladsheet.md](../../docs/spec/gladsheet.md); the public reference is
[docs/format/gladsheet.md](../../docs/format/gladsheet.md); the shared plumbing is
[`@gladoffice/gladformat`](../gladformat/README.md).
