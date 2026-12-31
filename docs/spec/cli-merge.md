<!-- SPDX-License-Identifier: Apache-2.0 -->

# `merge`: placeholders and mail merge

`gladoffice merge <template> --data <json> --out <path>` fills `{{key}}` placeholders in a
.docx, .pptx or .xlsx template (packages/cli/src/commands/merge-run.ts; the MCP tool
`merge`). This spec covers the mail merge (audit D5, 2026-11-18): records and repeating
table rows. Alpha (owner decision, 2026-11-19). Beta (2026-12-30) adds Word's own merge fields,
labels, and File › Mail merge… in Docs (In Docs, below).

A Word document is filled by one module, `packages/docs-core/src/mail-merge.ts`, for Docs, its
assistant, the CLI and MCP: in the markup of its parts (`replaceInPart`), so that everything a
field does not touch, a table's format included, stays as it was. `mail-merge-join.ts` beside it
joins the copies.

## Word's merge fields (docx)

- A `MERGEFIELD` is a field like `{{name}}`, filled in the format of its result, with its `\b`,
  `\f` and `\*` switches. Word writes `_` in a field's name for a space in the column's; both
  match. A name without a column stays a field and counts as unresolved, shown as `«name»`; so
  does one that only some records have, in the others as the text `«name»`.
- `NEXT` goes on with the next record on the same copy, as in Word's own label documents.
- The other fields of Word's merges (`IF`, `SKIPIF`, `ASK`, `ADDRESSBLOCK`, `GREETINGLINE`), and
  a `MERGEFIELD` inside another field, stay as they are.

## Labels (docx)

`--labels` (MCP `labels`, a check box in Docs): the first table is a sheet of labels. Its first
cell, with its format, is written into the table's other cells of the same width, a record each; a
narrower cell is the space between labels. There are as many sheets as the records need; the last
one's other cells are empty.

## In Docs

- **File › Mail merge…** (after Export) opens a dialog. Without a field in the document it says how
  to write one. Else: rows pasted from a spreadsheet, or a table opened (the first sheet of an
  .xlsx, a .csv or a .tsv), its first row the names of the columns, read as Bulk create reads them
  (`@gladoffice/platform/table-records`); names match in any case. A workbook's parts are found
  in any letter case, as in Sheets (`respelledZip`, `@gladoffice/ooxml-repair/part-case-zip`;
  `a workbook whose parts are stored in other capitals is a table too`). Nothing leaves the browser.
- The page with one record in it is shown, with steps to the previous and the next one: the
  document's own HTML export with its fields filled, in a frame without scripts. It shows the
  document's look, not its pages, and one record also where the document has `NEXT` fields.
- **One document** opens the copies as a new unsaved document in a tab; **Separate files (ZIP)**
  exports one Word document each, named by the document, the record's number and its first value.
  The open document is never changed. Fields without a column are named and stay.
- The check box **Labels** is there when the document has a table.
- The assistant's `merge_records {records, labels}` makes the one document in a background tab.
- Not there: sending e-mail, conditions, and array fields (a table has none).

## One record (as before)

Like Bulk create, merge trims the name between double braces and matches the whole
field name, including Unicode letters and internal spaces. Unknown names stay literal
and count as unresolved (`merge matches Unicode and spaced headings and reports unknown names`).

- `--data` is a JSON object (a file, inline JSON or `-` for stdin). Nested objects flatten to
  dotted keys (`due.date`); the report lists `used_keys`, `unused_keys` and
  `unresolved_placeholders` with location and cause, and `--on-missing error` makes an
  unresolved placeholder an error that writes nothing (`keep`, the default, writes it as it is).
- Merge includes Word headers, footers, notes, text boxes and comments, slide notes and tables,
  chart titles in presentations and workbooks, and worksheet print headers and footers.
- `--password <pw>` opens an encrypted template; every file filled from it is encrypted under the
  same password (docs-encrypted-files.md, CLI and MCP).

## Repeating table rows (docx)

- A field whose value is an array (`"items": [{"name": "Bread", "qty": 2}, …]`, or an array of
  plain values) is an **array field**. A Word table row whose text names it (`{{items.name}}`,
  `{{items.qty}}`; `{{items}}` for an array of plain values) is repeated once per entry, each
  copy filled from its entry (a field path inside the entry may be dotted). A row naming
  several arrays repeats as often as the longest; a missing entry or field leaves an empty
  cell. An empty array removes the row. The row's other placeholders are filled as usual.
- Array fields may be written in several formats; text an entry gives is never taken for a field.
- Rows repeat in Word tables only. Array placeholders outside a table row, and in .pptx and
  .xlsx templates, stay unresolved (`no_key`); a table nested inside a repeating row is not
  supported, nor is a row with a `NEXT` field in it.

## Records

- `--data` may be a JSON **array of objects**, one record each (at most 10,000). Every record is
  merged on its own copy of the template, with the rules above.
- **One document** (default, .docx only): the copies are joined into one Word document, each
  record a section of its own that starts on a new page, closed by the template's own section
  properties (page size, margins, headers and footers repeat per record). The first copy's
  package carries the styles, numbering, pictures and the rest; later copies' bookmarks are
  renamed (`name_2`, ids offset) and their paragraph ids dropped so nothing repeats; drawing
  ids are renumbered by the Office repair every save runs. Each letter keeps its own
  filled footnotes, endnotes and comment threads, including reply links. Note separators
  stay shared (`each letter keeps its own filled notes and comment threads`). A join where two bookmarks would
  still share a name or an id (Word's hidden `_GoBack` aside, kept per record) is refused
  with a suggestion of `--split`; headers and footers, their page numbers too, are shared by
  every record as before. A .pptx or .xlsx template with
  records needs `--split` (refused with a suggestion otherwise).
- **`--split`**: one file per record, for any of the three formats. `--out` is then a name
  pattern: `{n}` is the record's number (1-based), `{{key}}` a field of the record (characters
  a file name cannot hold become `-`; an empty value gives the number). A pattern with neither
  gets `-<n>` before its extension (`letter.docx` → `letter-1.docx`, `letter-2.docx`). Two
  records that would write the same file are refused.
- **Report:** the summary counts records and files; `detail.records`, `detail.filled` (all
  records), `detail.outputs` (with `--split`), `used_keys` (any record), `unused_keys` (unused
  by every record) and `unresolved_placeholders`, each with `record` (1-based) first in its
  location. `--on-missing error` checks every record before anything is written.
- **CSV** (trial, 2026-12-11): `--data` may name a `.csv` or `.tsv` file. Its header row names
  the fields and each row is a record, as in a JSON array. Every value stays the text the file
  holds (`980.00`, `01067` and `1e3` are written as they are): a placeholder has no number
  format, so nothing is converted. Two columns with the same name are refused, naming it, before
  anything is written: one of them would silently fill every placeholder; so is a column with
  values under an empty header cell (conversions.md, Value rules). Inline data and stdin stay JSON, and so does MCP's `data`: an
  MCP client already holds the records it read, and the tool list has no bytes to spare. `guide search "mail merge"`
  finds the command (the guide search indexes every command's summary and options).
- **MCP:** `merge`'s `data` takes an object or an array of records, and `split` is a boolean;
  the tool text stays within the tool-list budget.

A repeated row substitutes its fields once. A field that a picture or another field divides
is unresolved, including under `--on-missing error`. A key absent from some
records is still unused if no record used it.

- `repeated rows keep field syntax in supplied text literal`
- `strict merge refuses a field that another field divides`
- `unused keys include optional columns no record used`

## Acceptance

`packages/cli/tests/merge-records.test.ts`: `an array of records makes one docx with a section
per record`, `--split writes one file per record named by {n} or a field`, `a table row naming
an array field repeats once per entry`, `records merge into one file for docx only`, `two
records sharing a bookmark name are refused`, `two records sharing a bookmark id are refused`,
`a bookmark in a text box and in its fallback copy is read once`, `bookmarks written with
single quotes are read by their names and ids`, `each record keeps its own _GoBack, written
as before`, `a CSV file is read as records, every value as text`, `a CSV file with two columns
of one name is refused`, `two records that would write the same file are refused`, `each
record starts a new page with the template page size, margins and headers`; `guide search finds a
command by its summary`, `guide search finds a command by its options`
(`packages/cli/tests/guide-search.test.ts`); the
single-record tests in `packages/cli/tests/merge.test.ts` keep passing;
`--labels fills the first table, a record per cell`. The core:
`packages/docs-core/tests/mail-merge.test.ts` (`text in the runs of a field’s marks stays`, `a row
after NEXT repeats for the next record’s list`, `a picture that divides a field stays in a
repeated row`, `a merge field reads its column in a repeated row, and one record without it is
told`, `names the fields after NEXT`, `a label with a recorded paragraph change stays whole`).
Docs: `the preview fills Word’s merge fields as the merge does`, `apps/docs/tests/mail-merge.test.ts`, and
`e2e/web/docs-mail-merge.spec.ts`: `a pasted table fills a letter, and One document opens the
copies in a tab`.
