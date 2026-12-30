<!-- SPDX-License-Identifier: Apache-2.0 -->

# The `.gladsheet` format (schema 1)

A `.gladsheet` file is an Excel workbook kept in a form that git can diff and merge. It holds
exactly what the `.xlsx` holds: every worksheet is one text file in which every non-empty cell
is one line under a row block with a stable id, every cell format is a small file named by its
content, the defined names are one line each, and everything else is kept as canonical XML
next to them. The same entries are either a ZIP file or an unpacked folder.

**Status: compatible from Alpha on.** From Alpha on, changes are additive and compatible;
a file of a newer minor version opens read-only ([README.md](README.md), Status).

|                 |                                          |
| --------------- | ---------------------------------------- |
| Extension       | `.gladsheet` (a ZIP file, or a folder conventionally named `<name>.gladsheet`) |
| Media type      | `application/vnd.gladoffice.spreadsheet+zip` (the `mimetype` entry) |
| Container       | ZIP, or a folder with the same entries |
| Version field   | `"schema": 1` and an optional `"minor"` in `workbook.json` (this version: schema 1, minor 0) |
| JSON Schema     | [gladoffice.com/schema/gladsheet.json](https://gladoffice.com/schema/gladsheet.json) (this version, pinned: [gladsheet-1.0.json](https://gladoffice.com/schema/gladsheet-1.0.json)) |
| Reader, writer  | `gladsheetToXlsx`, `xlsxToGladsheet` (`packages/gladsheet/src/decode.ts`, `encode.ts`) |
| The two forms   | `packGladsheet`, `unpackGladsheet`, `isGladsheetZip` (`packages/gladsheet/src/container.ts`) |
| Checker         | `checkGladsheet` (`packages/gladsheet/src/check.ts`) |

The specification the code follows is [docs/spec/gladsheet.md](../spec/gladsheet.md). A
`.gladsheet` is not a second workbook model: it is the Excel package in another shape. A
program that edits it can edit the cell lines and leave the rest alone; a program that only
needs the workbook decodes it to an `.xlsx`.

## The package

| Entry                        | What it holds |
| ---------------------------- | ------------- |
| `mimetype`                   | the ASCII text `application/vnd.gladoffice.spreadsheet+zip` |
| `workbook.json`              | the envelope (below) |
| `sheets/<sid>.gst`           | one sheet: its properties, columns, rows and cells, and its other elements (below) |
| `styles/<name>.txt`          | one cell format, named by the hash of its content (below) |
| `names.txt`                  | the defined names, one per line, sorted |
| `media.txt`                  | the binary parts: one line per part, its package name, a tab and its `media/` entry |
| `cache/<sid>.tsv`            | optional, derived: a sheet's cached formula results (never needed to open the file) |
| `marks/<sid>/<id>.txt`       | layout marks: what a save did to the rows of a sheet (below) |
| `parts/<part>`               | every other package part as pretty XML: the workbook part without its sheets and names (`parts/xl/workbook.xml`), the styles part without its cell formats (`parts/xl/styles.xml`), the workbook's relationships without its sheets, the theme, drawings, charts, tables, pivot tables, comments, `docProps/core.xml`, the package relationships `_rels/.rels` (as `parts/_rels/%2Erels`), `[Content_Types].xml`, … |
| `media/<16 hex>.<ext>`       | a picture, a printer setting, a VBA project, anything not XML: named by the first 16 hex digits of the SHA-256 of its bytes, stored once |

`<sid>` is a sheet id: 6 characters of `abcdefghijkmnpqrstuvwxyz23456789` (no `l`, `o`, `0`
or `1`). Row ids and mark ids are the same shape. On the first import an id is derived from
the sheet's name (and a row's from the sheet's name and the row's number), so two people who
import the same xlsx get the same files; after that a save carries ids over from the files it
replaces (a renamed sheet keeps its id), new rows get random ids, and a new sheet's id is
derived from its name, so two branches that add a sheet of one name write one file (git merges
it, or conflicts in it) and never two sheets of one name.

No entry name has a segment that starts with `.` (folder writers keep away from dot-files): in
`parts/`, a segment that starts with `.` is written `%2E` and the rest, and one that starts
with `%` is written `%25` and the rest.

There is no `kind` entry: a `.gladsheet` has one kind, and `mimetype` names it. A file written
by hand may leave out `parts/` entirely: the reader supplies the workbook part, the package
relationships and the content types.

**The ZIP form.** `mimetype` is the first entry, stored (not compressed), with no extra field
and its sizes in its local header, as in EPUB, OpenDocument, `.glad` and `.gladdoc`. The
other entries follow sorted by name. Every entry is dated 1980-01-01. Media in a compressed
format are stored; the rest is deflated. GladOffice reads at most 10 000 entries, 256 MiB an
entry and 512 MiB in all, and its writer refuses to write a ZIP past these limits (the save
fails and the file stays as it was) rather than one that would not reopen.

**The folder form.** The folder holds exactly the entries of the ZIP, `mimetype` included, as
files. Reading either gives the same entries. A writer writes only the files that changed and
removes the entries the new workbook no longer has; it never touches dot-files such as `.git`.

**Text.** Every text entry is UTF-8 with LF line ends and no byte order mark; a reader accepts
CRLF. Entries under `media/` are bytes named by their hash whatever their extension (a `.txt`
part keeps its CRLF; one a checkout gave CRLF reads as its LF bytes when those are the bytes
its name says). A line ends only at LF: U+2028 and U+2029 are characters of the line
(in a JSON string the writer writes them as JSON escapes, backslash `u2028` and backslash
`u2029`; a reader accepts them raw). The same workbook always gives the same bytes: nothing
of the save (no time, no counter) is stored. A folder that a checkout gave CRLF line ends (`core.autocrlf`, `text eol=crlf`) is
read as it is; a save that changes nothing does not write it again, and a text file that does
change keeps its CRLF, so the save shows the lines it changed and not every line. To keep LF
on every machine, see [Keeping a workbook in git](#keeping-a-workbook-in-git).

## workbook.json

Pretty JSON, two-space indent. It holds nothing a save changes but the workbook's Info, so two
saves that leave the Info alone never conflict on it.

| Field          | Required | Meaning |
| -------------- | -------- | ------- |
| `format`       | yes | `"gladsheet"` |
| `schema`       | yes | `1`: the major version |
| `minor`        | no  | the additions within `schema` the file uses, a whole number (0 when absent); GladOffice writes `0`. A reader that has a lower minor still opens the file, read-only ([Versions and extensions](#versions-and-extensions)) |
| `name`         | no  | a label for people, set by a program that has one. GladOffice never takes it from the file or folder name (renaming a file or a folder changes no byte of it) and keeps what the file has |
| `info`         | no  | the workbook's metadata: the common metadata of every GladOffice format ([README.md](README.md), Common metadata), see [Info](#info) |
| `workbookPart` | yes | where the main part lives in the xlsx: `xl/workbook.xml` (its shell is `parts/xl/workbook.xml`) |
| `defaultStyle` | no  | the style name of the default cell format; a cell in it has no style on its line |
| `activeSheet`  | no  | the id of the sheet the workbook opens on, when it is not the first |
| `extensions`   | no  | data of other programs, kept verbatim and never interpreted (reverse domain keys) |

The order of the sheets is not a list here: each sheet file says its `order`, so two branches
that add a sheet each add a file and touch nothing else.

### Info

`info` holds the common metadata (`title`, `description`, `keywords`, `authors`, `license`,
`licenseText`, `source`, `language`; [README.md](README.md), Common metadata), its fields in
that order, each left out when empty. It holds no other field: Excel's subject and category
stay in `parts/docProps/core.xml` and its company in `parts/docProps/app.xml`.

- **One place.** The writer lifts the metadata Excel keeps in `docProps/core.xml` out of
  that part into `info`: `dc:title` (`title`), `dc:creator` (`authors`, the names joined with
  `"; "`), `cp:keywords` (`keywords`, joined with `"; "`), `dc:description` (`description`)
  and `dc:language` (the primary `language`). `parts/docProps/core.xml` keeps the rest. The
  reader writes them back into `core.xml`, before its other elements and in that order, and
  creates the part, with its relationship and content type, when the package has none.
- **Only what reads back the same.** An element is lifted when it is the field's only element,
  has no attributes and no child elements, is not empty, and `info` gives back exactly its
  text: a `dc:creator` of `Ann;Bob` (which would come back as `Ann; Bob`), keywords separated
  by commas, a language that is not a BCP 47 tag or a text over the field's limit stays in
  `core.xml`. Reading the Info (`readGladsheetInfo(files)`) takes a field from `info` and,
  where `info` has none, from `core.xml`.
- **What Excel cannot hold.** `license`, `licenseText`, `source`, the authors' roles and the
  further languages have no place in an `.xlsx`: the `.xlsx` the file decodes to leaves them
  out. Excel holds lists as one string, so a save keeps the richer values of the version it
  saves over (`xlsxToGladsheet(xlsx, {previous})`) where Excel's say the same: the roles when
  the names read the same in Excel's one string (so an author `Doe;Jane` keeps its name and
  role), the keywords, the further languages when the primary one is the
  same, and `license`, `licenseText` and `source`. A value the `.xlsx` changed wins
  ([README.md](README.md), Common metadata, In other formats).
- **The Info as set.** The `info` option (`xlsxToGladsheet(xlsx, {info})`: the Info the
  editor's Document properties or a `setDocumentInfo` set) is the one writer of the Info: its
  fields go into `info` as they are, never through Excel's strings (a keyword `Paris, France`
  stays one keyword), and `core.xml`'s elements of those fields are dropped (the reader writes
  them back); a field it does not give is lifted as above. A field it gives with the string
  `core.xml` already holds, or with the value that string reads as (keywords `a,b` for
  `["a", "b"]`), is not a change: it is lifted as above too, so a value Excel holds
  its own way (a `dc:title` with `xml:lang`, a language `en_US`) stays in `core.xml`
  untouched when only another field changed. A field it changes must be valid common
  metadata: else the save is refused with its path (`Info: language[0] is not valid`). The
  app's save and the CLI's `sheet apply` both write through it.
- **No times.** `info` has no created or modified time; `core.xml`'s created time stays where
  it is, and its modified time is not stored (normalisation 3).

## The sheet file `.gst`

A `.gst` file starts with `#gst 1`. Then come directives (lines starting with `#`), sections
(`[cols]`, `[rows id-cell]`, `[merges]`) and the lines of a section:

| Line | Meaning |
| ---- | ------- |
| `#sheet <key=value …>` | the sheet: its keys are below |
| `#root <worksheet …>` | the start tag of the worksheet, with its namespace declarations |
| `#rel id=… type=… target=…[ mode=External]` | one relationship of the sheet (its drawing, comments, tables, hyperlinks); `type` is short for the usual OOXML types |
| `#x <element/>` | one other element of the worksheet (views, format properties, conditional formats, validations, hyperlinks, page setup, …) as one line of XML, in its place |
| `#raw "<json>"` | a sheet the codec does not model (a chart sheet, a worksheet it cannot read): the whole part as a JSON string; the format index of a cell or row (`s="3"`) or a column (`style="3"`) in it is written `~<style>` as on a cell line (`s="~1a2b3c"`), since export numbers the formats anew; an index that names no format stays a number |
| `[cols]`, then `A width=12 customWidth=1`, `B:D style=~1a2b3c …` | the columns, one range per line, with the attributes of `<col>` |
| `[rows id-cell]` | the rows: `row`, cell and `gap` lines (below) |
| `[merges]`, then `A1:D1` | the merged ranges, one per line |

The keys of `#sheet`:

| Key     | Meaning |
| ------- | ------- |
| `name`  | the sheet's name |
| `order` | an integer: the sheets are in order of it (a tie is broken by id, with a warning) |
| `state` | `hidden` or `veryHidden` (absent: visible) |
| `part`  | the part name the sheet had in the xlsx, when it is not the usual `xl/worksheets/sheet<n>.xml` (or `chartsheets/`, …): those names are counters, allocated in sheet order on export |
| `type`  | a sheet that is not a worksheet: its relationship type (`chartsheet`, …) |
| `ct`    | such a sheet's content type |

A value with a space, a double quote, a brace or a backslash, or an empty value, is written as
a JSON string (`name="Q1 data"`).

**Rows.** `row <id>[ <key=value> …]` starts a row block; its attributes are those of `<row>`
(height, hidden, outline level, `s=~<style>`) without the row number. **The row number is the
position**: the n-th row block is row n, plus the rows of the `gap <n>` lines before it. A run
of up to 32 empty rows is written as empty row blocks (so an inserted blank row is a block of
its own); a longer run is a `gap`. Row ids are unique in the sheet.

**Cells.** Under its row, indented by two spaces, one line per non-empty cell, in column
order:

```text
  <column>[ ~<style>][ {<key=value> …}] <value>
```

- `column`: the letters, `A` to `XFD`.
- `~style`: the style name; absent for the default style.
- `{…}`: other attributes of the cell (`cm`, `vm`, `ph`), `f.<name>` for the attributes of an
  array or dynamic-array formula (`f.t=array f.ref=E2:E9`), `x` for child elements kept as
  XML. `f.gs-abs=1` says the formula is written in A1 text (below).
- `value`: a number as the file wrote it (`0.1` stays `0.1`); a string as a JSON string
  (`"Item"`); `TRUE` or `FALSE`; an error (`#N/A`, `#DIV/0!`, …); a formula, `=` and its text
  with `\\`, `\n`, `\r` and `\t` escaped; `x"<xml>"` for what the line cannot say (rich text
  as its `<si>`, a date cell `t="d"` as its whole `<c>`). A cell with only a style has no
  value.

There is no shared-string table: strings are on their lines. **Cached results of formulas are
not stored**; the cells an array formula spills into are its results, not content, and are
not stored either.

**Formulas.** The text is Excel's A1 syntax, with two rules that make inserting a row change
no formula line:

1. Shared formulas are written out, one formula per cell.
2. A reference to the formula's own sheet whose row is within 8 rows of the formula's row and
   has no `$` on the row is written relative to it: `E@` is the same row, `E@-1` the row
   above, `B@+8` eight rows below, `@-1:@+1` a range of whole rows. Every other reference (a
   far row, `E$4`, a reference qualified with a sheet name, a whole column, a structured
   reference) keeps its A1 text. So the total `=SUM(G4:G603)` in row 605 is
   `=SUM(G4:G@-2)`, and `=E5*F5` in row 5 is `=E@*F@`.

Letters past Excel's last column, XFD, are a name and not a reference: `YTD1` is never
shifted when a shared formula is written out, nor written relative. Nor is a name whose end
looks like a cell after a letter of any script (a CJK name ending in `A1`), and a 3-D range of sheets
(`SUM(Q1:Q4!B2)`) is a sheet prefix whose first end is never a cell.

The writer checks that decoding gives back the formula's text; when it would not (rare: a
name that looks like an encoded reference), the cell says `f.gs-abs=1` and keeps the A1 text.

## Styles

A cell format is a file `styles/<name>.txt`: a comment line for people (never read), then its
content, one `key: value` line each:

| Key | Value |
| --- | ----- |
| `numfmt` | the number format: a JSON string, or the number of a built-in format |
| `font`, `fill`, `border` | the element, as one line of XML |
| `alignment`, `protection`, … | the other children of the format, as one line of XML each |
| `xf` | the other attributes of the format (`applyFont=1 xfId=0`) |

The name is the first 6 hex digits of the SHA-256 of the content (longer when two contents
share them). Two branches that make the same format make the same file; a writer never
removes a style file, so a merge can only add them. The named cell styles ("Normal", "Good"),
the differential formats of conditional formats and table styles stay in
`parts/xl/styles.xml`, with each named style's font, fill and border written inside it. So does
a custom number format that another kept part names by its id (a pivot table's data field,
`numFmtId="165"`): `parts/xl/styles.xml` keeps it in `numFmts` with that id, and the formats of
the style files are numbered around it.

## Names

`names.txt` has one defined name per line, sorted by scope and name:

```text
<scope> "<name>"[ {<key=value> …}] = "<formula>"
```

`scope` is `*` for the workbook or the id of the sheet the name belongs to; the attributes are
those of `<definedName>` (`hidden=1`, `comment=…`).

## A minimal file

`workbook.json`:

```json
{
  "format": "gladsheet",
  "schema": 1,
  "workbookPart": "xl/workbook.xml"
}
```

`sheets/k3f9qa.gst`:

```gst
#gst 1
#sheet name=Sheet1 order=1000
#root <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
[rows id-cell]
row a2b3c4
  A "Hello"
  B 41.5
  C =B@*2
```

With `mimetype`, these are a whole `.gladsheet`: one sheet with a word, a number and a
formula (`=B1*2`). The reader supplies the workbook part, the relationships and the content
types.

## A worked example

An order book after a save that inserted a row, and a summary sheet. `workbook.json`:

```json
{
  "format": "gladsheet",
  "schema": 1,
  "minor": 0,
  "name": "Order book",
  "info": {
    "title": "Order book 2026",
    "authors": [
      {"name": "Lena Fischer"},
      {"name": "Ravi Shah", "role": "editor"}
    ],
    "license": "LicenseRef-Internal",
    "language": ["de-DE", "en"]
  },
  "workbookPart": "xl/workbook.xml",
  "defaultStyle": "be1cb0",
  "extensions": {"com.example.planner": {"owner": "finance"}}
}
```

`sheets/3zja6m.gst`:

```gst
#gst 1
#sheet name=Orders order=1000
#root <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
#x <sheetViews><sheetView workbookViewId="0"><pane ySplit="2" topLeftCell="A3" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>
[cols]
A width=18 customWidth=1
B:D width=11 customWidth=1
[rows id-cell]
row ygse4w ht=22 customHeight=1
  A ~c6f0af "Order book"
row 9ikgqa
  A ~c6f0af "Item"
  B ~c6f0af "Qty"
  C ~c6f0af "Price"
  D ~c6f0af "Amount"
row dumjs9
  A "Item 1"
  B 1
  C ~037e2e 2.5
  D ~037e2e =B@*C@
row zdkhit
  A "Item 1b"
  B 4
  C ~037e2e 3
  D ~037e2e =B@*C@
row 7b3uiv
  A "Item 2"
  B 2
  C ~037e2e 2.5
  D ~037e2e =B@*C@
row mprn55
  C "Total"
  D ~037e2e =SUM(D@-3:D@-1)
[merges]
A1:D1
```

`sheets/6bme9k.gst`:

```gst
#gst 1
#sheet name=Summary order=2000
#root <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
[rows id-cell]
row s97ik9
  A "Total"
  B =Orders!D6
row 6znjj4
  A "Rate"
  B ~037e2e 1.2
```

`styles/be1cb0.txt`:

```style
# font 11pt Calibri
numfmt: 0
font: <font><sz val="11"/><name val="Calibri"/></font>
fill: <fill><patternFill patternType="none"/></fill>
border: <border><left/><right/><top/><bottom/><diagonal/></border>
xf: xfId=0
```

`styles/c6f0af.txt`:

```style
# font bold 11pt Calibri
numfmt: 0
font: <font><b/><sz val="11"/><name val="Calibri"/></font>
fill: <fill><patternFill patternType="none"/></fill>
border: <border><left/><right/><top/><bottom/><diagonal/></border>
xf: applyFont=1 xfId=0
```

`styles/037e2e.txt`:

```style
# numfmt "#,##0.00"; font 11pt Calibri
numfmt: "#,##0.00"
font: <font><sz val="11"/><name val="Calibri"/></font>
fill: <fill><patternFill patternType="none"/></fill>
border: <border><left/><right/><top/><bottom/><diagonal/></border>
xf: applyNumberFormat=1 xfId=0
```

`names.txt`:

```text
* "Rate" = "Summary!$B$2"
6bme9k "Total" {hidden=1} = "Summary!$B$1"
```

`marks/3zja6m/vfpknv.txt`:

```mark
move after start
rows zdkhit
```

`marks/3zja6m/hz7cbm.txt`:

```mark
refs after vfpknv
cell 6bme9k s97ik9 B
```

- Row 4 (`zdkhit`) was inserted: in `git diff` it is one added row block. The amount formulas
  (`=B@*C@`) and the total (`=SUM(D@-3:D@-1)`, that is `=SUM(D3:D5)` in row 6) did not change.
- The summary's `=Orders!D6` refers to the total by row number; the save that inserted the row
  rewrote it, and wrote the `move` mark and, against that mark, a `refs` mark that names the
  formula's cell (`cell 6bme9k s97ik9 B`: the Summary sheet, the row `s97ik9`, column B)
  (below).
- Three formats, each a file; the bold header and the money format are on the cell lines.
- `info` is the workbook's metadata. Its `.xlsx` has the title, the authors `Lena
  Fischer; Ravi Shah` and the language `de-DE` in `docProps/core.xml`; the editor's role, the
  license and the second language stay here.
- `extensions` carries another program's data, kept and written back unchanged.

## Layout marks and the check

Git merges `.gst` files by lines. Edits of different cells, edits in different sheets, new
formats, new sheets, column widths, and a row inserted on one branch with a cell edited below
it on the other all merge cleanly and correctly. Two things a text merge cannot see:

1. **Both branches inserted, deleted or reordered rows of one sheet.** Their positional text
   (a far total, a merged range, a formula on another sheet) may agree by accident or be a
   row off.
2. **One branch moved rows of a sheet, and the other wrote something that points into that
   sheet by row number**: a formula on another sheet, a formula with a far or `$` row or a
   near row other than its own (`E@-5`: a row inserted between the two moves one of them), a
   merged range, a conditional-format or validation range, a defined name. This includes the
   branch that moved the rows itself: the formulas its save rewrote for the move are right in
   its own layout, and a row off once the other branch's moves are merged in.

The writer records both in the file, as **layout marks**: small files under
`marks/<sid>/<id>.txt`, one directory per sheet, a random id each, so two branches add
different files and git never conflicts on them.

| Line | Meaning |
| ---- | ------- |
| `move after <id>[ <id> …]` | a save that inserted, deleted or reordered rows of the sheet; it replaces the move marks it names (`start`: none) |
| `rows <rowid> …` | the rows it inserted, by id |
| `deleted <n>` | how many rows it deleted |
| `refs after <id>` | a save that wrote references into the sheet by row number, against the sheet's move mark of the time (`start`: none) |
| `cell <sid> <rowid> <column>` | a formula it wrote, by sheet, row and column |
| `name <scope> <name>` | a defined name it wrote |
| `line <sid> <text>` | a merged range or `#x` line it wrote (the first 60 characters); or a chart series formula it wrote, as `<part> <formula>` under the sheet it points into |

A save (with the files it replaces) that changes the row number of any row that survives
(appending below the last row is not a move) removes the sheet's marks and writes one `move`
mark that names the move mark it replaces. A save that writes a positional reference into a
sheet (a formula it adds or changes, a merged range or `#x` line, a defined name, a chart
series formula `<c:f>` in a `charts/` part) writes one
`refs` mark for that sheet: against the sheet's current move mark, folding in the `refs` marks
with the same `after`, or, when the same save moved the sheet, against the `move` mark it just
wrote. A save of values only writes no mark; a first import writes none. Every save drops
from the marks it keeps the rows, names and lines the workbook no longer has (nothing is left
to review there, and a deleted name's text must not outlive it), and a `refs` mark left with
none; a mark it prunes is written as a new file, never edited in place, so that it cannot
conflict with a branch that folds the old one away.

**`checkGladsheet`** reads only the files, never git. Two `move` marks of a sheet mean both
branches moved its rows: a review issue naming the inserted rows (`Orders!4:4`). A `refs` mark
whose `after` is not the sheet's single current move mark was written against an older row
layout: a review issue naming each cell (`Summary!B1`), name and line. After a merge of two
branches that both moved the sheet, that is every cell either save wrote into it, so the check
names the exact formulas that may be a row off and not only the sheet. Marks the check reports
are kept by later saves until a save is told the person reviewed them; then they collapse into
one fresh `move after start`.

**Column changes can merge silently.** Columns have letters but no stable ids. Inserting,
deleting or moving columns alone writes no `move` mark. For example, one branch inserts a
column at B on Range and the other writes `=Range!F2` in Pivot!A20. The amount moves to G2,
but the merged formula still reads F2. Its `refs` mark matches the current row layout, so
`gladsheet check` can report no issues. After merging, review formulas that point into the
changed columns, including those on other sheets.

Two more findings need no marks. A formula, defined name or chart series formula that names a
sheet the workbook does not have (one branch added `=Orders!D9` while the other renamed or
removed Orders) is a `missing-sheet` review issue naming each cell, name or chart part. An
internal relationship, of a sheet or of a carried part, whose target is no part, medium or
sheet of the workbook (a merge kept a drawing and dropped its picture) is a `dangling-ref`
review issue naming the part and the target. Both stay until the reference is fixed.

A hand edit writes no marks, so the check cannot see the merge of a hand edit that moves rows.

## Declared normalisations

Decoding gives an xlsx equal to the one encoded in every cell value, formula, format, size,
name, rule and part, except:

1. Cached formula results are not stored; the decoder writes them back only from `cache/`,
   and sets `fullCalcOnLoad` so the workbook recalculates when it opens.
2. The shared-string table is rebuilt in first-use order; inline strings and `t="str"` cells
   become shared strings; shared formulas are written out. In XML kept verbatim (a sheet the
   codec cannot model, a section it does not know) a SpreadsheetML shared-string cell becomes
   an inline string, since the table it points into is not stored; an extension's element
   of the same name stays as it is. A prefixed shared-string table is read as if unprefixed,
   and so are a workbook, a styles part and a worksheet written with a SpreadsheetML prefix
   (`<x:workbook>`, as the Open XML SDK can write them): they export unprefixed. A workbook
   whose sheets the reader does not find keeps its shared-string table.
3. `calcChain.xml`, `dimension`, row `spans`, `selection`, the scroll position of a view
   (`topLeftCell`; a frozen pane's is its split), `tabSelected`, window geometry, an empty
   `definedNames`, `docProps/app.xml`, and `docProps/core.xml`'s modified time,
   last-modified-by and revision are not stored; `dimension` is recomputed.
4. The integers are allocated anew: `sheetId`, the sheets' and shared strings' relationship
   ids, `localSheetId`, the cell-format, font, fill, border and number-format indices, and
   the numbers in sheet part names of the usual pattern (`xl/worksheets/sheet3.xml`). Cell
   formats no cell, row or column uses are left out.
5. A cell whose format has exactly the content of the default format loses its `s`; an empty
   row at the end (one that held only spilled results) is dropped.
6. XML parts are pretty-printed: attribute order and whitespace between elements may change,
   comments and processing instructions are dropped, the XML declaration is rewritten, and
   literal line ends in text are normalised as every XML parser reads them.
7. `[Content_Types].xml` is sorted.
8. The elements of `docProps/core.xml` that `info` holds ([Info](#info)) are written before
   the part's other elements, in the order `dc:title`, `dc:creator`, `cp:keywords`,
   `dc:description`, `dc:language`, with the prefixes the part declares for their namespaces;
   a namespace the part does not declare gets its usual prefix (`dc`, `cp`), or the first of
   `dc1`, `dc2`… the part does not bind when that one stands for another namespace.

A `.gladsheet` is not byte-identical to the `.xlsx` it came from, so a digital signature does
not survive; encrypted workbooks cannot be read.

## Versions and extensions

`schema` is the major version and `minor` counts the additions within it. This version is
schema 1, minor 0; a file without `minor` is minor 0. The rule is the one all the formats
share ([README.md](README.md)):

- **A higher `schema`** is refused as a whole with the `newer_format` error of every format
  ("This workbook was made with a newer GladOffice (file schema N; this version reads 1).
  Update GladOffice to open it."; Sheets shows the shell's newer-file notice), so a file is
  never opened with what the reader does not know dropped and then saved back without it. A change to the text grammar or to what a field
  means is a new `schema`.
- **The same `schema` and a higher `minor`** opens. The reader ignores the fields of
  `workbook.json` that it does not know, and `checkGladsheet` says so with a `newer-minor`
  warning ("made by a newer GladOffice …"). The file is read-only until Save As: Sheets shows
  the notice and its Save writes nothing over the file; Save As writes a copy at the reader's
  minor, without what the reader ignored; the command line refuses to write over it (`sheet
  apply` without `--out`, `convert … --force`, `gladsheet check --reviewed`). A minor adds only
  fields to `workbook.json` and new entries; the `.gst` text and every other entry mean the
  same at every minor. A writer writes the lowest minor the file actually uses (README.md,
  Versions and extensions).
- **At the reader's own minor or lower**, a field of `workbook.json` that this version does
  not define is refused with its path (`unknown field "colour"`), and so is a key of `info`
  (`unknown field "info.colour"`). So are a `#sheet` key, a line or a value the grammar does
  not have, with the file and line, at every minor.
- **At every minor**, a value of `info` the common metadata does not allow is refused with its
  path (`info.authors[0].role is not valid`); a newer minor may add keys to `info`, which a
  reader of a lower minor ignores.

The one place for other data is `extensions` in `workbook.json`: an object GladOffice keeps
verbatim, writes back when it saves and never reads.

The JSON Schema of `workbook.json`,
[gladoffice.com/schema/gladsheet.json](https://gladoffice.com/schema/gladsheet.json), is
generated from the reader's own table (`packages/gladsheet/src/schema.ts`). It describes the
fields of this version's minor: it rejects what the reader refuses, and a field a newer minor
added.

## Keeping a workbook in git

The desktop app can keep a folder's history in git by itself: there each save of a `.gladsheet`
is a version, its folder form kept as its files ([docs/spec/git-folder.md](../spec/git-folder.md)).

Save the workbook as a `.gladsheet` folder (Sheets: Save as, "GladOffice Spreadsheet Folder";
the command line: `gladoffice convert book.xlsx book.gladsheet --folder`) inside a repository
and commit it as any other files. No merge driver or git configuration is needed. Nothing
about the file depends on its name (`workbook.json` has no name taken from the file or
folder), so renaming a `.gladsheet` folder is a rename in git and nothing else.

Keep the text files LF on every machine with a `.gitattributes` in the repository
(`text=auto` leaves the pictures and any other binary alone):

```gitattributes
**/*.gladsheet/** text=auto eol=lf
**/*.gladsheet/media/** binary
```

The second line keeps git from changing the line ends of a medium that looks like text (a
`.txt` part), whose name is the hash of its bytes.

A reader accepts CRLF, and a save into a folder that has CRLF keeps it (see Text), but with
the attribute a checkout on Windows never changes the line ends in the first place. After a
merge:

- A conflict leaves markers in a `.gst`, `names.txt` or another text file; the reader refuses
  the file with the file and line. Resolve it in the lines (a cell line is one cell, a row
  block one row), then run `gladoffice gladsheet check`.
- A clean merge may still need a look: `gladoffice gladsheet check <folder>` (and the Sheets
  editor when it opens the file) names the rows and formulas to review. After checking them,
  `gladoffice gladsheet check --reviewed` (or a save in Sheets) collapses the marks.
- Two branches that added a row each got different random ids; two that generated the same
  id (very rare) are repaired on read: the later row gets a new id, with a warning.

`cache/` is derived: leave it out of the repository (`.gitignore`) unless a tool that cannot
calculate needs the values.

## Validation

- **`checkGladsheet(files)`** returns every issue with its code, severity, entry and line, and
  for a review issue the sheet and the cells. Errors refuse the file, warnings are repaired on
  read, review issues ask a person to check named rows and formulas:

  | Code | Severity | Meaning |
  | ---- | -------- | ------- |
  | `not-gladsheet` | error | no `mimetype`, or not this one |
  | `zip` | error | a malformed ZIP, or an entry name that leaves the workbook |
  | `xlsx` | error | the xlsx to encode cannot be read |
  | `field` | error | a field of `workbook.json` that is unknown or of the wrong type, or two sheets of one name |
  | `schema` | error | another schema than 1 (a newer one is the `newer_format` error, below) |
  | `conflict` | error | a git conflict marker, with the file and line |
  | `syntax` | error | a line the grammar does not allow, with the file and line |
  | `missing` | error | a style, media entry, sheet or part the workbook refers to |
  | `media` | error | a `media/` entry whose bytes do not match its name |
  | `xml` | error | an XML entry that is not well-formed |
  | `duplicate-id` | warning | a row id used twice in a sheet |
  | `sheet-order` | warning | two sheets with the same `order` |
  | `newer-minor` | warning | a `minor` newer than the reader's: unknown fields are ignored and the file is read-only |
  | `unknown-entry` | warning | an entry that is not part of the workbook (a note put in the folder, a file the table above does not name): never read; a folder save keeps it in place, a ZIP save leaves it out |
  | `rows-moved` | review | both branches moved rows of a sheet |
  | `stale-refs` | review | references written against an older row layout |
  | `missing-sheet` | review | a formula, defined name or chart series that names a sheet the workbook does not have |
  | `dangling-ref` | review | a relationship whose target is no part, medium or sheet of the workbook |

  `gladsheetToXlsx` refuses a file with an error. A file of a newer `schema` is not checked:
  `checkGladsheet` and `gladsheetToXlsx` throw the `newer_format` error every GladOffice format
  gives (README.md, Versions and extensions).
- **The command line.** `gladoffice gladsheet check <path>` runs the same check on a file or a
  folder; `gladoffice convert in.gladsheet out.xlsx` decodes it.
- **These examples.** The examples on this page are read by the real reader in
  `packages/gladsheet/tests/format-doc.test.ts`, and its tables are compared with the code, so
  they cannot drift from it.
