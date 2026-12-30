<!-- SPDX-License-Identifier: Apache-2.0 -->

# `merge`: placeholders and mail merge (CLI and MCP)

`gladoffice merge <template> --data <json> --out <path>` fills `{{key}}` placeholders in a
.docx, .pptx or .xlsx template (packages/cli/src/commands/merge-run.ts; the MCP tool
`merge`). This spec covers the mail merge (audit D5, 2026-11-18): records and repeating
table rows. Alpha (owner decision, 2026-11-19); there is no app part (a MERGEFIELD source
picker in Docs is not part of it) and no feature switch.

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
- Rows repeat in Word tables only. Array placeholders outside a table row, and in .pptx and
  .xlsx templates, stay unresolved (`no_key`); a table nested inside a repeating row is not
  supported.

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

A repeated row substitutes its fields once. A field split by formatting that cannot be
expanded is unresolved, including under `--on-missing error`. A key absent from some
records is still unused if no record used it.

- `repeated rows keep field syntax in supplied text literal`
- `strict merge refuses a split array field it cannot expand`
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
single-record tests in `packages/cli/tests/merge.test.ts` keep passing. No E2E: there is no
app part.
