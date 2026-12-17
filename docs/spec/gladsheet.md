<!-- SPDX-License-Identifier: Apache-2.0 -->

# `.gladsheet`: the git-friendly Sheets format

Owner decision, 2026-11-24 (Alpha): Sheets gains `.gladsheet`, a native format that git can
diff and merge, as a **Save as type**. The CLI and the MCP server read, write, convert and
check it. Plain git only: **no merge driver, no textconv, no git configuration** (the owner
rejected those). What a text merge cannot see is reported by a **check**
(`checkGladsheet`, `gladoffice gladsheet check`), which the Sheets editor also runs when it
opens a `.gladsheet`. The design and the measurements come from the proof of concept
(`tmp/gladsheet-poc/DESIGN.md`, `RESULTS.md`, outside the repository; its merge driver is not
productised); the public reference for readers and writers is
[docs/format/gladsheet.md](../format/gladsheet.md). The sister format is
[`.gladdoc`](gladdoc.md); everything not said here is as there.

## What it is

- A **lossless projection of an Excel package**, not a second workbook model. Sheets stays
  xlsx-native ([editors/spreadsheet.md](editors/spreadsheet.md)); `.gladsheet` is a **codec
  at the package boundary**: open = `.gladsheet` → xlsx bytes in memory → the editor as today;
  save = the editor's xlsx bytes → `.gladsheet`.
- **Layout `id-cell`.** Every worksheet is one text file `sheets/<sid>.gst`; every non-empty
  cell is one line under a row block `row <id>` with a stable row id; the row number is the
  position (empty runs longer than 32 rows are `gap <n>`). Every resolved cell format is a
  file `styles/<hash>.txt` named by its content; defined names are one line each in
  `names.txt`; every other package part is canonical XML under `parts/`; binaries are
  `media/<sha256-16>.<ext>` (the `.glad` rule).
- **No counters, no derived data** in the files: no shared-string table, style indices,
  `sheetId`, `rId`, `localSheetId`, `calcChain`, `dimension`, `spans`, selection, scroll,
  `tabSelected`, window geometry, modified time or `app.xml` statistics (its typed `Company`, `Manager` and `HyperlinkBase` stay, document-info.md); they are rebuilt on
  export. **Cached formula results are not stored**; an optional derived sidecar
  `cache/<sid>.tsv` carries them (written only when asked, never needed to open the file).
- **Formulas**: shared formulas are expanded to one formula per cell; a same-sheet reference
  whose row is within 8 rows of the formula's own row and has no `$` on the row is written
  relative to it (`=E@*F@`, `=SUM(G4:G@-2)`), so inserting a row changes no formula line. The
  writer checks that decoding gives back the original text, else it keeps the A1 text.
- **Verify or fall back.** A sheet the codec cannot model rides as one raw part; what the
  text does not model is verbatim OOXML (`#x` lines, `parts/`). No xlsx feature is dropped.
  Only an `si` in the SpreadsheetML namespace takes a table index (`a vendor si in another
namespace takes no shared-string index`). When a raw sheet keeps its indexes (it does not
  parse, its inlining passes the limit, or a cell's index is not in the table), the table is
  kept, normalized to its SpreadsheetML `si`, and the export's modelled strings follow it in
  the same part and relationship (`a raw sheet that keeps its shared-string indexes keeps the
table`; `a kept table and modelled string cells export as one table with one relationship`).
  A macro sheet or dialog sheet rides verbatim and keeps its indexes too, so a shared-string
  cell in it keeps the table the same way (`a macrosheet kept verbatim keeps its shared-string
text`, `a dialogsheet kept verbatim keeps its shared-string text`; retro review r7), its `t`
  read as XML decodes it, character references too (`a macrosheet whose cell says t="%s" alone
keeps its shared-string text`; retro review r8).
  Otherwise its shared-string cells become inline strings (the table is not stored), each `<si>` put
  in the cell's SpreadsheetML prefix with the table's other namespace declarations it uses;
  a declaration that would rebind that prefix moves, with its uses, to a free prefix (`an
inline string keeps its namespace when the table used its prefix for another`,
  retro-hardening review r5).

## Conventions shared with `.glad` and `.gladdoc`

Pretty deterministic text (same workbook, same bytes; LF, a reader accepts CRLF; no BOM; ZIP
entries dated 1980-01-01), stable random ids and no global counters (ids derived from the sheet
name and the row on first import, so two people importing one xlsx get the same files; carried
over from the previous version on save), strict fields plus `extensions`, and a ZIP form and an
identical folder form (writing a folder writes only changed files and never touches
dot-files).

**One forward-compatibility rule** (owner decision, 2026-11-25, shared with `.gladdoc`,
[gladdoc.md](gladdoc.md) and [../format/README.md](../format/README.md), Versions and extensions;
`readVersion` in `@gladoffice/gladformat`): `"schema": <major>` and an optional `"minor": <n>`. A
higher major is refused; the same major with a higher minor opens with the `workbook.json` fields
it does not know ignored and is **read-only until Save As** (the editor says "made by a newer
GladOffice", the CLI never writes over it); an unknown field at the reader's own minor or lower
stays an error. A minor adds only fields of `workbook.json` and new entries; a change to the
`.gst` text or to what a field means is a new major. GladOffice publishes minor 0 and writes
`"minor": 0`.

**Info** (owner decision, 2026-12-03, Alpha; part of 1.0, as nothing was released). `workbook.json`'s `info` is the common
metadata, as `.gladdoc`'s `document.json` holds it ([gladdoc.md](gladdoc.md), Info;
docs/format/gladsheet.md, Info): the encoder lifts the core.xml metadata into it, keeps what
Excel cannot hold from the `info` option or the previous version, and the decoder writes it back
into `docProps/core.xml`, with the same shared code (`@gladoffice/ooxml-repair/doc-info-lift`).

**Line ends and names** (2026-11-25). Every text entry reads as LF whatever its line ends (a
checkout with `core.autocrlf` may convert a folder: `lfEntries`); a folder writer leaves a CRLF
file alone when only its line ends differ and keeps CRLF in a file it changes (gladdoc.md,
`writePackageFolder`). `workbook.json`'s `name` is a label for programs that have one
(`xlsxToGladsheet`'s `name` option, carried from the previous version); the CLI no longer derives
it from the file or folder name, so renaming a file or folder changes no byte. The format page
gives the `.gitattributes` that keeps the text files LF on every machine and leaves binaries
alone:

```gitattributes
**/*.gladsheet/** text=auto eol=lf
**/*.gladsheet/media/** binary
```

|              |                                                                                |
| ------------ | ------------------------------------------------------------------------------ |
| Extension    | `.gladsheet` (a ZIP file, or a folder conventionally named `<name>.gladsheet`) |
| Media type   | `application/vnd.gladoffice.spreadsheet+zip` (the `mimetype` entry)            |
| `kind` entry | none: a `.gladsheet` has one kind, and `mimetype` identifies it                |
| Version      | `"schema": 1`, `"minor": 1` in `workbook.json` (`"format": "gladsheet"`)       |

The media type follows `.gladdoc`'s full word (`…document+zip`); the proof of concept's
`…sheet+zip` and its `kind` entry are not used.

## Merges and the check (no driver)

Git merges `.gst` files by lines. Edits of different cells, different sheets, new styles, new
sheets, column widths, a row inserted on one side and a cell edited below it on the other all
merge cleanly (the proof of concept's matrix). A text merge cannot see two things, and the
format makes them visible without git configuration:

1. **Both branches inserted, deleted or reordered rows of one sheet** (their positional text,
   such as a far total or a merged range, agrees by accident or is one row off).
2. **One branch moved rows of a sheet; the other wrote something that points into that sheet
   by row number** (a formula on another sheet, a formula with a far or absolute row, a merged
   range, a conditional-format or validation range, a defined name).

**Layout marks.** The writer records, in the file, when a save changes the row layout of a
sheet or writes positional references into it. Marks are small files under
`marks/<sid>/<id>.txt` (one directory per sheet, random 6-character ids from the row-id
alphabet), so two branches add different files and git never conflicts on them:

```
move after <id>[ <id> ...]          a save that inserted, deleted or reordered rows of the sheet
rows <rowid> ...                     the rows it inserted (by id), for the report
deleted <n>                          how many rows it deleted
```

```
refs after <id>|start                a save that wrote positional references into the sheet,
cell <sid> <rowid> <col>             against the sheet's layout <id> (the move mark that was
name <scope> <name>                  current; `start` before any)
line <sid> <first 60 characters>     a merged range or `#x` line of the sheet, or a chart's
                                     series formula (`<part> <formula>`, sid: the target)
```

The writer (with `previous`):

- A save that changes the row number of any surviving row of sheet S (insert above or
  between, delete, reorder; appending below the last row is not a move) removes every mark
  of S and writes one `move` mark whose `after` names the move mark(s) it replaces (`start`
  when none).
- A save that adds or changes a formula with a positional reference into S (a reference to S
  from another sheet, or on S a row reference that is not `@`-relative), a merged range or
  `#x` line of S, a defined name pointing into S, or a chart series formula (`<c:f>` in a
  carried `charts/` part) pointing into S, writes one `refs` mark against S's
  current move mark, folding in (and removing) the `refs` marks of S with the same `after`. **When
  the same save moves S**, the `refs` mark is written against the `move` mark the save just wrote
  (2026-11-25, from the format review): the formulas it rewrote for the move are right in its own
  layout, so one branch alone raises nothing, but after a merge with a branch that moved S too
  the mark is against an older layout and the check names those cells (`Summary!C2`: the formula
  that said `=Orders!D9`) instead of only the sheet. Edits of values only write no mark.
- Marks of a sheet that a check flags are kept as they are (so the next save does not hide
  the finding) until the save is told `reviewed`; then they collapse into one fresh `move`
  mark. A removed sheet's marks go with it. A first import writes no marks.

**`checkGladsheet(files)`** reads only the files, never git:

- two or more `move` marks of a sheet → `review` issue "both branches inserted or deleted
  rows of sheet _S_", naming the inserted rows by their current numbers;
- a `refs` mark whose `after` is not S's single current move mark → `review` issue "written
  against an older row layout of _S_", naming each cell (`Summary!B2`), name or line (after a
  merge of two moves of S, every cell either save wrote into it);
- a formula, defined name or chart series formula that names a sheet the workbook does not
  have (`=Orders!D9` added on one branch while the other renamed or removed Orders; an
  external `[1]Orders!` reference is not one) → `missing-sheet` review issue naming each
  cell, name or chart part. It needs no mark: it stays until the reference is fixed, and
  `reviewed` does not clear it (2026-12-17);
- an internal relationship, of a sheet (`#rel`) or of a carried part (`parts/…/_rels/`),
  whose target is neither a part, a medium nor a sheet of the workbook (one branch removed a
  picture's last use and its medium, the other drew it again) → `dangling-ref` review issue
  naming the source part, the target and the sheet that holds it; the xlsx would carry a
  broken relationship. Same lifetime as `missing-sheet` (2026-12-17);
- plus every structural reason a file is refused or repaired (as `checkGladdoc`): the
  mimetype, `workbook.json`'s fields and schema, conflict markers (file and line), the `.gst`
  grammar, duplicate row ids (repaired on read: a warning), a style name without a file, a
  sheet order tie (a warning), a `minor` newer than the reader's (`newer-minor`, a warning),
  missing `parts/` and `media/` entries, media hashes.

Issues have a severity: `error` (refused), `warning` (repaired on read), `review` (the file
opens; a person should check the named rows and formulas). A hand edit writes no marks, so the
check cannot see a hand edit's merge; the format page says so.

Measured goal (the proof of concept's 28 scenarios, plain git): no silent corruption without
an issue; no review issue on a clean merge of edits that do not touch positions.

## Package `@gladoffice/gladsheet`

`packages/gladsheet`, Apache-2.0, a core package (no browser globals, no UI; `check:core-env`),
ported from the proof of concept (`gladsheet.py`, `gsguard.py`). It reads and writes OOXML
itself; shared-formula expansion and near-relative references are its own small tokenizer
(the proof of concept's, checked against `openpyxl`'s translator), unless
`xlsx-gateway`'s formula shifter serves through its public exports. ZIP through `fflate`
with `@gladoffice/zip-gate`'s limits for untrusted input. The generic package plumbing it
shares with `@gladoffice/gladdoc` (XML tokenizer and canonical writer, deterministic ZIP,
stable JSON, conflict-marker line, safe entry paths, random ids) lives in one place,
`packages/gladformat` (Apache-2.0, core), moved out of `packages/gladdoc`, not copied.

- `xlsxToGladsheet(xlsx: Uint8Array, options?: { previous?: GladsheetFiles; name?: string; reviewed?: boolean; cache?: boolean; info?: Metadata }): GladsheetFiles`
  — `previous` is what the file held before this save: sheets keep their ids (by name, then
  by order), rows keep theirs (longest common subsequence by content, then similarity in
  order), style files are never removed, layout marks are written (above). `cache` writes the
  `cache/` sidecar from the xlsx's cached values. `info` is the workbook's Info as the editor or
  the CLI holds it; without it the previous version's `info` gives what Excel cannot hold.
- `readGladsheetInfo(files: GladsheetFiles): DocInfo` — the workbook's Info
  (docs/spec/document-info.md): `info` over the values `parts/docProps/core.xml` still holds,
  and Excel's subject, category and company.
- `gladsheetToXlsx(files: GladsheetFiles): Uint8Array` — a valid xlsx, counters allocated
  here, `fullCalcOnLoad` set; cached values written back only from `cache/`.
- `packGladsheet(files)` / `unpackGladsheet(zip)` — the ZIP form.
- `isGladsheetZip(bytes)` and `GLADSHEET_MIMETYPE`, also the light subpath
  `@gladoffice/gladsheet/sniff` (no codec).
- `checkGladsheet(files): GladsheetIssue[]` — above. An issue is
  `{ code, severity: 'error' | 'warning' | 'review', path, line?, message, sheet?, cells? }`;
  `cells` are A1 references (`Orders!A7:H8`, `Summary!B2`) or names for the notice.
- `hasNewerMinor(files)` — whether the file is of a newer minor (read-only); `checkGladsheet`
  also returns the `newer-minor` warning.
- `gladsheetSchema(id)` (`schema.ts`, from the table in `fields.ts`) — the JSON Schema of
  `workbook.json`, published at `gladoffice.com/schema/gladsheet.json` and `gladsheet-1.0.json`
  (`apps/web/config/site-meta.ts`; Site metadata in architecture.md). It describes the fields of
  the reader's minor.
- `GladsheetError` (`code`, `path`, `line`, `detail`), `GLADSHEET_SCHEMA`, `GLADSHEET_MINOR`;
  `GladsheetFiles = Map<string, Uint8Array>`. Every function is synchronous.

## Sheets editor

- **Open.** A `.gladsheet` file opens in Sheets through `kindRegistry` (extension, media
  type, sniffed by its stored `mimetype`); the editor decodes it to xlsx bytes and opens those;
  the tab's format is `gladsheet`. The codec is a lazy module
  (`apps/sheets/src/web/gladsheet-format.ts`); no first-open budget changes, and the build
  check refuses the codec in any first-open chunk (`node tools/check-web-build.mjs`; the
  shell sniffs with `@gladoffice/platform/zip-head`'s `isGladsheetPackage`).
- **The check on open.** The editor runs `checkGladsheet` on the opened files. Errors refuse
  the file as a decoding error does (worded with file and line: "This GladOffice
  spreadsheet cannot be read: sheets/k3f9qa.gst:12: …"). When there are `review`
  issues, a notice says "This workbook was merged in git. Check these rows and formulas:" with
  the cells and rows named (each once, in the issues' order; an issue without cells names
  its sheet; at most 8, then "and N more"), and that saving marks them as reviewed. The
  notice is Sheets' existing one for what an opening found (an info toast shown for 20 s,
  and the status line until the next message, as the cut CSV's notice); no extra
  controls. Saving the workbook marks them as reviewed (the editor's save passes
  `reviewed: true`; a recovery copy passes `false`, so a restored copy still shows the
  notice). UI strings English first, translated later. `missing-sheet` and `dangling-ref`
  have no marks to collapse, so no save clears them: their cells, names, chart parts or sheet
  (a relationship of a workbook-level part names its target part) are listed apart, in a
  second notice, "These refer to a sheet or file the workbook does not have: … They stay
  listed until the reference is fixed; saving does not clear them." (`appGladsheetLasting`,
  the same eight-then-"and N more" list; 2026-12-17).
- **A file of a newer minor** (2026-11-25; the shared rule above) opens: the editor shows the
  notice "This workbook was made by a newer GladOffice. It opens read-only: use Save As to keep a
  copy." (`appGladsheetNewer`, before the review notice when both apply) and tells the shell
  (`EditorContext.onSaveAsFirst`, the frame message `save-as-first`, shell.md), which makes the
  tab's first Save a Save As ([gladdoc.md](gladdoc.md), Docs editor). The Save As writes a copy at
  minor 0 with the ids carried; what the reader ignored is not in it. The file itself is never
  written.
- **Save.** A tab whose format is `gladsheet` saves `.gladsheet`, encoded with the files it
  opened (or last saved) as `previous`: a one-cell edit changes one line and no ids.
- **Info.** File › Document properties reads a `.gladsheet` tab's Info with
  `readGladsheetInfo` from the file it opened or last saved (roles, license, source, every
  language), and a save passes the Info chosen in the session as the encoder's `info`.
- **Save As.** Save as type lists "GladOffice Spreadsheet (.gladsheet)" always (full
  fidelity, not an export format; from another format a copy, shell.md › Save as type) and, where folders can be written,
  "GladOffice Spreadsheet Folder (.gladsheet)", exactly as `.gladdoc`'s folder form
  ([gladdoc.md](gladdoc.md), Folder form, in detail; the shared platform package folders,
  which open the folder of every package media type in `FOLDER_PACKAGES`,
  `packages/platform/src/platform.ts`). Its Save as type id is `gladsheet_folder`; reopened, it
  stays a folder (gladdoc.md, Folder form, A file opened from a folder remembers it).
- **Macros** (coordinator decision, 2026-11-25, as an `.xlsx` can never hold macros). A
  `.gladsheet` made from an `.xlsm` keeps the VBA project as a binary part (`media/`), so it
  remembers its macros. A workbook with a VBA project (an `.xlsm` tab, or a `.gladsheet` that
  holds one) lists `.xlsm` (macros kept) and `.xlsx` with the `macros` notice ("Macros are
  not saved in this format.", the notice Docs shows for `.docm` as `.docx`); `.xlsx` is written
  without the VBA project, its relationships and content types, and with the workbook's
  plain content type. A `vbaProject` part is never written into an `.xlsx`. The removal is
  one helper for Docs, Sheets and the CLI: `dropMacros` in `@gladoffice/ooxml-repair`
  (with `hasMacros`).
- **Home and Help.** The Sheets card's lists and the format bubbles come from the
  registry and show `.gladsheet`; Help has `formats/gladsheet` (structure of
  `formats/gladdoc.json`), linked from XLSX and GLADDOC, with its "Technical specification"
  link to `/docs/file-formats/gladsheet` (docs-site.md).

## CLI and MCP

- `gladoffice convert in.xlsx out.gladsheet` (ZIP), `--folder` or an output path ending in
  `/` for the folder form; `gladoffice convert in.gladsheet out.xlsx` (file or folder), with
  cached values recomputed by the engine as `sheet apply` writes them; a `.gladsheet` that
  holds macros converts to `.xlsm` with them and to `.xlsx` without them (the result says
  `macros_removed`). An existing
  `.gladsheet` output (with `--force`) gives its ids to the rows and sheets that survive.
- `sheet read` / `sheet apply` / `sheet check` and the MCP tools `sheet_read`, `sheet_apply`,
  `sheet_check` and `convert` accept a `.gladsheet` file or folder; `sheet apply` writes back
  in the same form, carrying ids and writing layout marks. On a `.gladsheet`, `sheet read`'s
  `detail.info` is `readGladsheetInfo`, and `setDocumentInfo` patches that Info, which the save
  keeps as `info`.
- `gladoffice gladsheet check <path>` runs `checkGladsheet` and names each issue with its file
  and line or its cells; errors and review issues exit non-zero, warnings alone exit 0.
  `--reviewed` (after a person checked the named cells) rewrites the file with the marks
  collapsed and exits 0 when no error is left. `sheet check` on a `.gladsheet` reports the
  package's issues first, from the same check (a folder's stray files included), so the MCP
  `sheet_check` needs no `gladsheet` tool; `--reviewed` stays a command-line step.
- **A file of a newer minor is read-only for the CLI** (2026-11-25): `gladsheet check` and `sheet
check` print the `newer-minor` warning (exit 0), `sheet read` and every conversion out of it
  work, and every write over it (`sheet apply` in place, `convert … --force` onto it,
  `gladsheet check --reviewed`, the MCP tools the same) is refused with the code `output_exists`
  and "write a copy with --out <path> (Save As), or update GladOffice"; `--out` another path
  writes the copy at minor 0. The output's name is never written into the file (`name` above).
- The sheets guide says what `.gladsheet` is for (a workbook kept in git) and how to merge
  (plain git; a conflict is resolved in the `.gst` lines, then `gladsheet check`).

## Acceptance

Unit (`packages/gladsheet/tests`):
`every repo sample xlsx round-trips with equal normalised parts and values`,
`encoding is deterministic: the same xlsx gives the same bytes`,
`a one-cell edit changes one line and no ids`,
`an inserted row is one added row block and changes no formula line`,
`row ids survive a save against the previous files`,
`the ZIP and the folder form hold the same entries`,
`an unknown field in workbook.json is refused with its path`,
`a newer schema is refused`,
`a minor newer than the reader's opens with unknown fields ignored, with a warning`,
`an unknown field at the reader's own minor stays an error; a bad minor is a field error`,
`a file whose text entries have CRLF line ends reads as the same workbook`,
`a save that moves rows and writes a reference into the sheet marks the cell too`,
`a save that moves rows and rewrites a formula of the sheet itself marks that cell`,
`the .gladsheet JSON Schema accepts the envelopes the writer makes and the minimal one`,
`rejects what the reader refuses`, `a field of a newer minor is the one thing the schema rejects
and the reader opens` (`tests/schema.test.ts`, with Ajv; the published files `are published as the
current schema and one pinned to its version, each with its own address`,
`apps/web/tests/site-meta.test.ts`),
`a file with conflict markers is refused with the file and line`,
`a style name without a file is an error`,
`near-relative formulas decode to the original text`,
`both branches moving rows of one sheet is a review issue`,
`a formula written against an older row layout is a review issue`,
`a defined name written against an older row layout is a review issue naming it`,
`a merged range written against an older row layout is a review issue naming it`,
`a merge of value edits and a row insert raises no review issue`,
`reviewed collapses the marks`, and the Info tests (`tests/info.test.ts`): `info round-trips
every field and the xlsx holds what Excel can`, `an xlsx's core.xml metadata is lifted into info
and written back`, `a workbook without metadata has no info`, `a bad or unknown info field is
refused with its path`,
`the previous version's or the given info keeps what Excel cannot hold`, `a decoded file without
core.xml gets one with its relationship and content type`. The codec review of 2026-12-15
(`tests/saves-reopen.test.ts`): `a cell with U+2028 or U+2029 is saved and reopens`, `a
hand-written cell line with a raw U+2028 is read`, `a workbook written with a prefix (x:) keeps
its shared strings`, `a workbook with more entries than a reader opens is not packed`, `a long
unchanged middle between two edits is matched without a stack overflow`, `a defined name past
the last column (YTD1) is not shifted or made relative`, `a near formula added against rows the
other branch moved is a review issue`, `a formula on its own row only (A@) writes no mark`, `a
deleted defined name leaves no trace in the marks`. Its leftovers
(`tests/carried-styles.test.ts`, 2026-12-17): `a raw sheet keeps the formats its cells, rows and
columns name`, `a pivot table's custom number format keeps its id and its code`, `a new cell
format does not take an id a pivot table holds`. The merge-check leftovers
(`tests/merge-check.test.ts`, 2026-12-17): `a formula added against a sheet the other branch
renamed is a review issue naming it`, `an external reference, a #REF! name and a sheet that is
there raise no missing-sheet issue`, `a chart series added against rows the other branch moved
is a review issue naming the chart`, `a relationship whose target a merge dropped is a review
issue`, `no repo sample has a missing-sheet or dangling-ref issue`.
In `packages/cli/tests/gladsheet-merge.test.ts` (real CLI edits through the engine, a
temporary repository, skipped without `git`):
`git merge of two branches merges cleanly where the proof of concept merged, every clean merge reopens valid, and every silent corruption is a review issue`
(scenario s29 is the format review's: one branch inserts a row, the other inserts one lower down
and writes a formula pointing into the sheet in the same save; a review issue must name the
cell, `Summary!D9`),
`a one-cell edit through the engine changes one line and no ids`.
The Excel corpus sweep is a tool, `packages/gladsheet/tools/excel-corpus.ts` (read-only
`confidence=high` xlsx, a table per feature flag); a fix it leads to gets a small synthetic test.
`sweeps the default corpus beside the main checkout` (`tests/corpus-cli.test.ts`) uses
`../fixtures-local/office-corpus` when no directory is passed.
Format page: `docs/format/gladsheet.md`'s examples open with the real reader and its tables
match the code.

Sheets and shell: `a .gladsheet opens in Sheets`, `Save As .gladsheet writes a file that opens
and saves with its ids`, `Save As .gladsheet writes a copy that opens on its own`, `saving a .gladsheet carries the row ids of the opened file`, `opening a merged
.gladsheet shows the review notice` (`apps/sheets/tests/gladsheet-bridge.test.ts`, with
`a .gladsheet the check refuses does not open, named with its file and line`, `names at
most eight cells, then how many more`, `references to a missing sheet or part are listed apart:
no save clears them` and `says that references to a missing sheet or file stay until fixed, not
cleared by saving`; E2E `e2e/web/sheets-gladsheet.spec.ts`),
`the .gladsheet codec is not in any first-open chunk` (`tools/tests/check-web-build.test.mjs`),
`a .gladsheet opens in Sheets (docs/spec/gladsheet.md)` (`apps/web/tests/file-kind.test.ts`),
`a dropped .gladsheet folder opens as its ZIP form` (`packages/platform/tests/platform-folders.test.ts`),
`a .gladsheet of a newer minor opens read-only until Save As` and `a newer GladOffice's workbook
opens with its notice, before the review notice` (`apps/sheets/tests/gladsheet-bridge.test.ts`; the
shell side is in gladdoc.md, Acceptance).

CLI: `the name is never taken from the file or folder name: renaming changes no byte`, `a
gladsheet of a newer minor opens read-only: check warns and no write goes over it`, `a packed
gladsheet of a newer minor opens read-only: no write goes over the file`,
`convert xlsx to gladsheet and back`, `convert to a gladsheet folder`, `sheet read and
apply accept a gladsheet file and folder`, `gladsheet check names a conflict marker`,
`gladsheet check reports a review issue and --reviewed clears it`,
`a gladsheet with macros converts to xlsm with them and to xlsx without them`, `a .gladdoc and
a .gladsheet keep the Info setDocumentInfo writes` (`packages/cli/tests/doc-info.test.ts`).

Macros: `dropMacros removes the VBA project from an xlsm and a docm`, `dropMacros leaves a
package without macros as it is` (`packages/ooxml-repair/tests/macros.test.ts`); `a workbook
with macros lists xlsm and xlsx, xlsx with the macros notice` and `Save As xlsx from a
workbook with macros writes no vbaProject` (`apps/sheets/tests/gladsheet-bridge.test.ts`).
