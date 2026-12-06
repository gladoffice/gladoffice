<!-- SPDX-License-Identifier: Apache-2.0 -->

# `merge`: placeholders and mail merge (CLI and MCP)

`gladoffice merge <template> --data <json> --out <path>` fills `{{key}}` placeholders in a
.docx, .pptx or .xlsx template (packages/cli/src/commands/merge-run.ts; the MCP tool
`merge`). This spec covers the mail merge (audit D5, 2026-11-18): records and repeating
table rows. Alpha (owner decision, 2026-11-19); there is no app part (a MERGEFIELD source
picker in Docs is not part of it) and no feature switch.

## One record (as before)

- `--data` is a JSON object (a file, inline JSON or `-` for stdin). Nested objects flatten to
  dotted keys (`due.date`); the report lists `used_keys`, `unused_keys` and
  `unresolved_placeholders` with location and cause, and `--on-missing error` makes an
  unresolved placeholder an error that writes nothing (`keep`, the default, writes it as it is).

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
  package carries the styles, numbering, pictures and the rest; later copies' caret bookmark
  and paragraph ids are dropped so nothing repeats; drawing ids are renumbered by the Office
  repair every save runs. A template with a bookmark (Word's caret bookmark aside) or with a
  field or bookmark in its headers, footers or notes (a page number too, any mark of field
  markup, Strict or Transitional; a part that does not parse counts; the parts its
  relationships name so, the package relationships read as UTF-8 or UTF-16 by their byte
  order mark) is refused with a suggestion of
  `--split`: a record's cross-reference, link or formula would name another's bookmark, and
  every record shares the headers. One record is written as it was merged (its bookmarks
  name only its own). A .pptx or .xlsx template with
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
- **MCP:** `merge`'s `data` takes an object or an array of records, and `split` is a boolean;
  the tool text stays within the tool-list budget.

## Acceptance

`packages/cli/tests/merge-records.test.ts`: `an array of records makes one docx with a section
per record`, `--split writes one file per record named by {n} or a field`, `a table row naming
an array field repeats once per entry`, `records merge into one file for docx only`; the
single-record tests in `packages/cli/tests/merge.test.ts` keep passing. No E2E: there is no
app part.
