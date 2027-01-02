<!-- SPDX-License-Identifier: Apache-2.0 -->

# Editors: Sheets on screen

Part of [editors.md](../editors.md); the other rules of Sheets are in
[spreadsheet.md](spreadsheet.md).

### Find and accents

- An accented letter is found however its accent is stored, in one character or in two, as in
  Design and Docs ([design-formatting.md](design-formatting.md), `composedText`), in the cells
  already loaded and in those still in the file, and in formulas. A plain `e` is not found
  inside an `é`.
- Replace and Replace All change exactly the letters found and leave the rest of the cell as it
  is stored. The assistant's `find_cells` and its replace over a large range
  find the same letters; a replace of up to 2,000 cells and the CLI's share the replacing
  (`replaceOccurrences`), not yet the finding (`expandToPrimitiveOps`).
- Replace of a rich text ends when the new text holds the old one (`caf` by `cafe`): Univer's own
  searched the new text again, without an end, and froze the tab.
- Univer compares the loaded cells itself:
  `patches/@univerjs%2Fsheets-find-replace@0.25.1.patch` composes a cell's text first.
- Acceptance (unit): `an accent stored as its own character is found in the file's cells`,
  `Replace changes exactly the accented letters found` (`apps/sheets/tests/lazy-find.test.ts`),
  `Univer finds and replaces an accent stored as its own character`
  (`apps/sheets/tests/find-accents.test.ts`), `finds an accent stored as its own character`
  (`apps/sheets/tests/workbook-search.test.ts`).

### Page Break Preview

- Page Layout reads the settings Print uses when the tab opens. Changing one fit dimension
  keeps the other from the file or the last edit. With fixed scaling both read Automatic.
  `Page Layout shows the saved print settings` (`file-settings.test.ts`),
  `changing fit height keeps the file’s width` (`ribbon-layout-page-setup.test.ts`).

- The preview uses the page setup that Print uses (`sheetPageSetup`): the file's paper,
  orientation, margins, scale and fit to pages, under what Page Layout changed since. Until
  2026-12-24 it took only the paper from the file, so a landscape sheet showed portrait pages.
- A sheet fitted to pages shrinks by Print's rule (`fitToPageScale`), both across and down, and
  its manual breaks are ignored, as on paper. The shrinking counts its print areas, or the whole
  sheet without one. The lines are still drawn from A1, outside a print area too.
- The code of the preview loads when it is first switched on, not with Sheets.
- The pages are drawn again when rows or columns change size, are hidden, shown, inserted or
  removed, and when a filter hides or shows rows.
- Acceptance (unit, `apps/sheets/tests/page-break-preview.test.ts`):
  `the preview of a landscape file has the file's orientation, margins and scale`,
  `a sheet fitted to one page shows no page break`,
  `a sheet fitted to pages shrinks to its print area alone`; (`tools/tests/check-web-build.test.mjs`)
  `Sheets first open excludes the print layout`; (`apps/sheets/tests/ribbon-view-review.test.ts`)
  `a filter draws the pages of the preview again`.

### Paste where the browser refuses the clipboard

- Paste and Paste Special of the ribbon and of the cell menu say "Please allow GladOffice to
  access your clipboard." when the browser refuses to give it. Univer meant to say it, but did
  not wait for the browser's answer (`patches/@univerjs%2Fui@0.25.1.patch`). Nothing is
  pasted then: Univer took the last copy made in the workbook, however old, and a cut would have
  moved its cells (`patches/@univerjs%2Fsheets-ui@0.25.1.patch`). Only a browser without a
  readable clipboard still pastes that copy.
- A notice of Univer's shown before its list of notices is on the page (a paste right after the
  file opens) waits for the list; it was lost (the same patch of `ui`).
- Acceptance (unit, `apps/sheets/tests/clipboard-refused.test.ts`):
  `a refused clipboard is said, and nothing older is pasted`; (`early-notice.test.ts`)
  `a notice shown before the notices are on the page waits for them`.

### Renaming a sheet at its tab

- A double click on the active tab edits its name and never begins a drag, however soon Enter
  ends it. Univer started its long-press timer with the second click and did not stop it while
  the name was edited, so a rename done within half a second left the tab fixed in the page and
  its sheet out of reach (`patches/@univerjs%2Fsheets-ui@0.25.1.patch`).

### Fills of tables and rules

- A table made in an opened file shows its header and stripes at once. A loaded cell without a
  fill holds an empty colour, so that a column's fill does not show through it; Univer let that
  colour, and the black of an automatic font, win over the table's style. A fill or another font
  colour of the cell itself still wins, as in Excel.
- An inserted row or column takes its neighbour's own format, never the colour that a conditional
  format shows there (the file was right; only the grid had it).
- Both are in `patches/@univerjs%2Fsheets@0.25.1.patch`.
- Acceptance (unit, `apps/sheets/tests/display-fills.test.ts`): `a table made in an opened file
shows its style, except over a fill or font colour of the cell`, `an inserted row or column takes
the format of its neighbour, not the colour a rule shows`.

### The filters of a sheet and its tables

- **Model.** A sheet has its own filter and one for each table that has a header and its filter
  buttons on. A filter is its table's name (none: the sheet's own), its area and its columns'
  criteria. The file is the source: `<autoFilter>` in the sheet and in each table's part. A criterion
  nobody changed is kept as the file writes it, also a colour, icon or dynamic one. What picks a filter
  for an op and what a criterion says of a cell is `packages/sheets-core/src/sheet-filters.ts`, for the
  editor, the assistant's ops, the CLI and MCP alike.
- **Which filter an op means.** `setFilter`: the one its range lies in (a whole table without its
  totals). `setFilterCriteria`, `clearFilter` and `reapplyFilter` take `tableName`; without it, the
  sheet's own filter, else the only one there is (for criteria: that has the column). `sheet read` says
  of each table in `features.tables` whether its filter is `active` (has criteria), `on` (only its
  buttons) or `off`. Where several
  fit, the op is refused and the tables are named. `clearFilter` takes the sheet's own filter off; a
  table's stays on with no criteria. `reapplyFilter` without `tableName` takes every filter of the sheet.
- **On the screen** the grid library holds one filter for a sheet. It is that of the table the
  selection is in, else the sheet's own, else the last one; the button of another table brings its
  filter in. That is only a view: the truth is one entry per filter (area, criteria, the rows it hides;
  `univer-sync/grid-filters.ts`), and the entries the grid does not show wait as they are. They move
  with rows, columns and dragged cells, a duplicated sheet gets them too, and a table's goes with its
  table. A change of filter is no edit: it makes no Undo step and nothing to save. A step names the
  filter it is in when it is made, and Undo and Redo put the whole entry back. Until all rows are
  loaded the grid stays with the sheet's own filter, else the first table's.
- **Rows.** A row is hidden when any filter over it says so: with two tables side by side, Clear in one
  leaves the rows the other hides. A row that any of them hides is a filtered one: a deletion, Clear and
  a copy pass over it, and SUBTOTAL leaves it out, whichever filter is in the grid. The file only says
  that a row is hidden, so once all cells are there each such row is given to the filter whose criteria
  say so, else to the one with a criterion that has no form here (a colour). The save writes only the
  filters that were changed, with the rows that are hidden then.
- With the buttons off the table's part has no `<autoFilter>`, the grid shows none on it, and only
  Filter or `setFilter` in it writes one. A table's filter cannot be turned off or laid elsewhere, which a notice says. Filter
  (Ctrl+Shift+L) over cells that reach beyond a table is refused, as the save has no place for it.
- A duplicated sheet takes each table with its filter, including a table made in this session.
  Before the copy the grid goes back to the sheet's own filter. The copy's formulas name its
  own tables, and a table created on the copy keeps its own name, range and filter.
- Left out: a duplicated sheet applies the sheet's own filter anew, so rows inserted since then hide there; the button of a table whose filter waits looks the same with and without criteria.
- Paste refuses a move that would leave a whole table behind on another sheet.
  The cut includes rows hidden by a filter, even at the end. Refusal leaves both sheets and
  Undo untouched. Paste Special can copy values or formats because the source stays in place.
- The filter of a table, also of one made in this session, never covers its totals row or anything below the table, whoever writes
  there: a person, an Undo, the assistant or the file as it loads. Univer spreads a filter over what is
  written just below it, so a choice hid the totals row, in the file too, and Clear did not bring it
  back once the file was opened again. The filter ends where the table's rows end now, also after an
  Undo brings the totals row back or rows move to just above it, which Univer leaves out; it moves
  the filter with other rows and columns itself. A row inserted above the totals joins the
  filter once something is written in it. Typing directly below a table without totals grows the table and filter
  together when the strip is clear (spreadsheet.md, Tables and their lines). A programmatic
  cell write alone does not grow either.
- The save finds a table by its relationship, in Transitional and Strict workbooks alike. Where the
  sheet names a table that the save does not find, it refuses the filter: a sheet's filter written
  over a table makes a file Excel repairs.
- Acceptance (unit): `the totals row never joins the filter of its table: typed into, undone, below an
inserted row, opened again`, `what is typed below a table stays out of its filter, as the table does
not grow, and the save takes it`, `a filter has all rows of its table after the totals row is deleted
and undone, and rows moved to just above it`, `a table whose filter buttons are off gets no filter, and a later table keeps its
own`, `a filter laid on a table whose buttons are off covers the table's rows without its totals`, `a choice in one column of a file's table keeps the other column's, on screen, in
the file and opened again`, `what the grid has no form for stays in a table's filter: a date group, a
hidden button, a sort`, `Clear takes a table's criteria away and shows its rows, and the button
stays`, `the Undo of a choice in a table's filter leaves nothing to save`, `a choice in a table that
an inserted row moved is written where the table is`, `a table without a header has no filter, as no
save could write one`, `the assistant sets a table's filter as its
button does` (`apps/sheets/tests/table-filter-edit.test.ts`); `the filter of a file's table is not
turned off, which is said where it is seen` (`apps/sheets/tests/table-filter-notice.test.ts`); `two
tables of a sheet keep their own filters: set, saved, opened again, one cleared`, `of two tables side
by side, Clear in one leaves the rows the other hides`, `the grid has the filter of the table the
selection is in, which is no edit`, `an Undo and a Redo go to the filter of their table, whichever is
in the grid`, `a colour or dynamic criterion stays in the file until its column is changed`, `a filter
that waits moves with an inserted row and hides anew when it is reapplied`, `the sheet's own filter
and a table's are apart: the one goes, the other stays`, `an op that several tables fit is refused
with their names, and the assistant reads them all`, `the Undo of a row inserted in a table leaves the
sheet's own filter where it is`, `rows deleted and cells cleared leave the rows a table hides`,
  `SUBTOTAL leaves out the rows of every filter, whichever is in the grid`, `a deleted table takes its
filter with it, and its Undo brings it back`, `a duplicated sheet has the filters of all its tables, on
screen and in the file`, `the Undo of a dragged table brings its filter back with it, and leaves no
second one`, `Clear leaves a row that was hidden by hand, also after a look at another table`, `a table
that was only looked at stays as the file has it`, `side by side, Clear in one table leaves the rows the
other's colour hides`, `a duplicated sheet takes a new table with its filter and formulas: C2 selected`,
  `a table created on a copy reopens with its filter and formula`, `the filter of a table made in this session is saved as the table's, also after
a row went`, `a table made in this session keeps its filter to its rows: typed below, a part of it
selected, a row inserted`, `a refused table move leaves Undo to clear the filter`,
  `a table shows filter buttons on the screen when the file has them on, or once it gets a
filter`, `a choice after a row was inserted hides no row by what another column hid before`
  (`apps/sheets/tests/table-filters.test.ts`); `a random series of edits leaves
every filter as the file has it` (`apps/sheets/tests/table-filter-series.test.ts`); `the
button of a table opens the panel of the grid's filter, which is then the table's`, `Ctrl+Shift+L over
cells that reach beyond a table is refused, and on the table it is saved`
  (`apps/sheets/tests/table-filter-choice.test.ts`); `finds the table of a Strict Open XML workbook`,
  `never lays a sheet's filter over a table it does not find`
  (`packages/xlsx-gateway/tests/table-filter-persist.test.ts`); `side by side, a choice or Clear in one
table leaves the rows the other's colour hides` (`packages/cli/tests/xlsx-gateway-ops.test.ts`); Rust:
  `a_tables_filter_comes_as_the_file_writes_it`.

### Statistics in the status bar

- Selected numbers show Average, Count and Sum, or whichever statistics are ticked in the status
  bar's menu. Univer shows all but Count only when it is told how many of the cells are numbers, so
  the ticks choose among what it would show and never take a value from it; until 2026-12-24 the
  number was withheld unless Numerical Count was ticked, and only Count appeared.
- Acceptance (unit, `apps/sheets/tests/status-bar-stats.test.ts`): `three numbers show the ticked
statistics, whichever they are`.

### Numbers typed in the grid library's panels

- A number, percentage or date typed in a panel of Univer (conditional formats, data validation, the
  filters, and every number field elsewhere) is read by the function that reads one typed in a cell
  (`typedText`), and shown as the Region writes it. The rule or filter, and the file, hold the plain
  number. Univer's fields read English notation only: `2,5` became 25 or 0, a validation rule was
  refused, and a filter hid every row (hand test, 2026-12-24).
- What is typed stays as typed while the field has it. A date becomes its serial number, as Excel
  stores it. A formula keeps English notation, as in a cell.
- A formula with an input method's full-width signs is held as its half-width form, as one typed in a
  cell is (`halfWidthFormula`), in every formula field and limit of data validation and conditional
  formats; the field goes on showing what was typed (`a rule's formula typed with full-width signs is held in half-width ones`).
- Over cells of dates, the limit of a filter condition, of a number rule of the conditional formats
  (in the list too) and of a decimal or whole number validation (in its name too) is shown as the
  Region's short date, with the time where it has one; `1.5` came back as 46143. The first 1,000 rows of
  the first column of the covered cells decide: there every number has a date format, as a date may
  also be the heading of a column of numbers. Without a number, the format of the last cell looked at
  decides. A number no text of the Region gives back
  exactly, or below 1, stays a number. The stored number never changes, and a rule or condition opened and
  accepted untouched changes nothing. The panels pass the covered cells on (the two patches below);
  Data Validation's names its rule. The alert at a refused cell still writes the number.
- A new validation rule from the panel over date cells starts at today in the workbook’s date
  system. Acceptance: `a new panel rule over dates starts at today and keeps an explicit 100`.
- A percent sign is a hundredth in a field of plain numbers. In one that counts in per cent already
  (a colour scale's, data bar's or icon set's limit, the top ten) it is the field's unit: `50%` is 50.
- A filter condition holds a number where numbers are compared: is equal to, is not equal to,
  greater, less, between. Every other condition (text contains, text is exactly, …) holds the text
  as typed.
- One module does it, loaded with the first panel (`apps/sheets/src/renderer/panel-numbers.ts`): it
  gives the library's number field its reader. The filter panel's plain text field takes the
  module's own field instead, for the conditions on numbers
  (`patches/@univerjs%2Fsheets-filter-ui@0.25.1.patch`).
- The list of conditional formats says "Equal to" of a number and of a text: the number is written as
  the Region does, the text stays (`patches/@univerjs%2Fsheets-conditional-formatting-ui@0.25.1.patch`).
- The filter's list of values has the numbers by size, whatever text their format or the Region makes
  of them; Univer sorted the texts, so 30 stood before 1,5 (the same patch).
- The Advanced Filter dialog reads its values with the same function, but an equality keeps
  a text the column holds: `1-2`, `10:30` or `5%` finds it in a column of texts. The message at a
  refused cell writes the rule's number as the Region does.
- "Is equal to" a number and "Text is equal to" are one criterion in a file, which names no operator
  for it. The panel shows it as the condition on numbers when its value is one, whichever of the two
  made it, and both compare what the cell holds with it as Excel does: a text `30` too.
- A filter of a file keeps what the file wrote, and is saved with it. One case is read as a number:
  a greater or less condition with a plain number in the Region's notation, never a date, as an
  older version saved `2,5` and such a condition with a text hides every row. An equal condition of
  a file may mean a text or a code (`1-2-2020`).
- Acceptance (unit, `apps/sheets/tests/panel-numbers.test.ts`): `a number field reads what is typed
as a cell does and shows the Region's decimal`, `a field that counts in per cent takes a percent
sign as its unit`, `Data Validation takes a decimal comma and keeps the plain number`, `a filter
condition with a decimal comma hides the smaller numbers only`, `the rule list writes a rule's
number as the Region does`, `a filter on a column of dates shows its limit as a date and keeps the
number`, `a decimal rule on cells of dates shows its limits as dates, in its name too`, `a date above a
column of numbers leaves its limit a number`, `a filter read from a file compares sizes with its number and keeps
every other text as written`; (`dialog-results.test.ts`) `reads a value as the Region's cells do`,
  `finds a text of the column as it is written, also one that reads as a date, a time or a per cent`.

### Undo while a cell is edited

- The Undo and Redo buttons, the shell's menu and the keys take one way, in the cell and in the
  formula bar: one guard before Univer's two commands. Undo takes back the typing and stops at the
  text the cell was opened with: loading the cell is no step, as undoing it wrote the previous
  cell's text into this one.
- The buttons' Undo is on while a cell is edited; a press on a button that is off took the focus from
  the text. Both fields hold the same steps, so a step taken back in one leaves the other none.
- A word the keyboard still composes is no step yet, so it is ended first and then taken back. A
  phone's keyboard composes nearly every word, and its Undo is the button (hand test, 2026-12-24).
- Acceptance (unit, `apps/sheets/tests/excel-shortcuts.test.ts`): `Undo by any way ends the word
being composed, and never takes back the loading of the cell`; (E2E,
  `e2e/web/sheets-focus.spec.ts`): `Sheets Undo pressed while the keyboard composes takes back that
word, never the loading of the cell`, `Sheets Undo in the formula bar takes back the typing by key
and by button, and still takes keys`.

### A new PivotTable

- Create, Edit and Refresh require the whole source sheet in the grid. Until then they report
  that a full load is needed and leave the output alone. Acceptance (`new-pivot.test.ts`):
  `Create and Refresh refuse a partially loaded PivotTable source`.
- Slicer, Timeline and PivotChart pressed before the file's PivotTables are read, right after an
  opening, run as soon as they are, on the PivotTable that was selected when they were pressed; before, their message to try again was replaced at once by the
  loading status, so nothing seemed to happen (`pivot-dialog-panels.test.ts`, `Slicer pressed before
the PivotTable is read opens its fields once it is`).
- Refresh, Refresh All, Edit PivotTable, slicers, timelines, GETPIVOTDATA and the assistant work on
  a PivotTable made since the file was opened as on one of the file, before and after a save.
  Cache records match the members of the row, column and report filter fields. A numeric
  member keeps its serial when the field also supplies values or is formatted as a date later.
  A new PivotTable lives in the edit journal alone: each command reads its definition from there
  (`apps/sheets/src/renderer/sheet-pivots.ts`,
  `packages/xlsx-gateway/src/glad/pivot-definition.ts`) and writes what it changed back there, so
  the save writes it once and Undo takes the change and then the PivotTable back. Until 2026-12-24
  they needed the workbook saved and opened again.
- Whole rows above a PivotTable and columns to its left carry its output and report filters
  with them on insertion, deletion, Undo and Redo. Lines below or to the right leave it in place.
  The grid, sheet apply and save use `splitsPivot` to refuse cuts through any body, filter or gap.
  Refresh writes at the moved location. Cell shifts, merges and dragged rows stay blocked.
  The editor refuses Subtotal before it can overwrite data on the output or source sheet.
- The cells of a PivotTable, new or the file's, are not cleared, sorted or split into columns, as in
  Excel. Until 2026-12-25 the grid did all of it, and Refresh then gave numbers without labels.
- Delete or Clear All over a selection that holds the whole of a PivotTable deletes it with its report
  filters, as in Excel; there is no button of its own. The assistant's `deletePivot` runs the same
  function (`apps/sheets/src/renderer/pivot-delete.ts`). Its slicer and timeline panels go, its
  PivotCharts become ordinary charts that keep their values, and all of it is one undo step. The
  cells beside its report filters stay. One that a timeline of the file filters, or whose definition
  is not read yet, is not deleted: nothing changes, and the message is that of its other cells. One
  of the file stands in `journal.pivotRemovals` until the save takes its parts out, and its place
  does not move with rows and columns meanwhile, so that Undo finds it where it was; the picture of a slicer the file has
  stays on the sheet until the saved file is opened again. Until 2027-01-01 only the cells went, and the
  PivotTable came back with its next refresh. Acceptance (`apps/sheets/tests/pivot-delete.test.ts`):
  `Delete over a whole new PivotTable takes it with its slicer and its chart, as one step`, `one of
the file is out of the saved file, and its rows can then go in the same save`, `the rows of one of the
file can go after it, and both come back`, `a PivotChart of the file keeps its values, on screen and
in the file`, `a PivotChart of the file keeps both levels of its categories, on screen and in the
file`, `the cells beside its report filters stay`, `one that a timeline of the file filters is
not deleted`, `after a save, a new one can have its name`, `the assistant deletes by cell or name, and
is told when there is none`.
- Whole rows and columns go in and out of a PivotTable source, also when the output shares its sheet
  (decision 2026-12-31; until then only rows could be inserted). The area it reads goes with the
  cells, as a table does: lines before it move it, lines inside widen or narrow it, lines behind it
  change nothing. The editor moves the area where each kind keeps it (`movePivotSources`,
  `apps/sheets/src/renderer/sheet-pivots.ts`): in the journal for a new one and for one of the file
  that was edited, which Undo puts back as it was, an edge column too; the definition read from the
  file keeps its area and is read with the operations of the journal (`pivotDefinition`). The save
  moves the area in the PivotTable's cache with the same operations, but not in a cache it writes anew
  for an edited one, whose area is the final one already; a new one is written after them. One rule
  serves both (`pivotSourceAfter`, `packages/xlsx-gateway/src/glad/sheet-positions.ts`): cells that
  move by themselves do not move the area, so a source that was cut and pasted is still read where it
  was. New rows count at the next Refresh.
- A PivotTable whose source is a table, or the whole range of one (its header row and its data, no
  totals), reads the table, as in Excel: rows and columns the table gets at its edges are in the
  source at once and in the PivotTable at the next Refresh, and the source goes where the table is
  moved to. Until 2026-12-31 the source kept its area, and Refresh was refused for a file of Excel
  that names a table. A defined name as a source stays without Refresh.
  - On the screen (`sheet-pivots.ts`) a new or edited PivotTable has the table's name in the journal
    (`sourceTable`, given when it is made over a table's range); one of the file is bound by the name
    in its cache, or by its area when that is a table's in the file. The area is looked up each time,
    so Undo needs nothing of its own. A table of the session that is deleted leaves the PivotTable
    its area.
  - The save (`settlePivotSources`, `packages/xlsx-gateway/src/glad/pivot-table-sources.ts`), for the
    editor, the CLI and MCP: at its end, a new cache names the table its area covers
    (`worksheetSource name="Sales"`, as Excel writes it). The table of a cache of the file is the one
    it read before the save, known by its part, not by the name or the place it has afterwards,
    which another table can take in the same save. The cache names that table, with its new name if
    it was renamed; one that has the table's area keeps its bytes until the table has another area.
    A table turned into a range leaves the area. A source in another workbook (`r:id`) is no table
    of this one, here and on the screen.
  - A field the PivotTable shows whose header is gone from the source (a header renamed while a
    column was added beside it) is not saved as blanks: a new PivotTable is then saved without
    records and read by Excel when the file opens (`refreshOnLoad`), and its cells stay as shown.
  - Size: 200 lines. Acceptance: `pivot-table-source.test.ts` in `apps/sheets/tests` (`rows typed
under the table of a new PivotTable are in it after Refresh and in the file, and Undo takes them
back`, `a PivotTable of a file that names its table is refreshed with the new rows`, `one that has the
area of a table follows it and names it in the file`, `a renamed column beside a new one leaves the
values to Excel, not blank`, `a table deleted again leaves its area`), in
    `packages/xlsx-gateway/tests` (renamed, moved, replaced and removed tables, a source in another
    workbook, a lost field) and in `packages/cli/tests` (`a pivot over a table names it, and one over a part of it does not`,
    `addTableRow lengthens the source of a file’s pivot`).
- A field is found by the name in its header, as Excel does (`sourceByField`,
  `packages/xlsx-gateway/src/glad/pivot-fields.ts`): a column put in is no field until Edit
  PivotTable, and a field whose column is gone stays in the cache without values. Before a person
  deletes a column that a PivotTable shows, sums or filters by, the app asks and names both; the
  assistant's and the CLI's op is refused with the same names. After it the PivotTable keeps its cells
  and Refresh names the missing field; Undo restores the range and the field. Edit PivotTable is
  refused when the columns changed and another PivotTable of the file shares the cache, whose fields
  it names by number. The header row, one
  row and one column of data stay, and cells, subtotals and dragged rows stay refused, in the CLI as in the editor.
  Acceptance (`pivot-source-rows.test.ts`, `xlsx-trial-ops.test.ts`): `columns put in and taken out of
the source are read by their headers, and Undo gives all back`, `a column whose field a PivotTable
uses goes only after the question, from a new one and one of the file`, `columns go in and out of the
source of a pivot, but not one it uses`.
- A new PivotTable is not laid over another one, nor over its report filters: they take two columns
  above its body and the blank row between (`pivotTaken`,
  `packages/xlsx-gateway/src/glad/pivot-place.ts`, for the editor and the CLI). Until 2026-12-25 only
  the bodies were compared, and the filters were written over.
- A PivotTable, new or the file's, reads its source sheet whatever the sheet is called now, also when
  another sheet has taken the old name (`pivotSourceSheetId`). Until 2026-12-25 it said that the
  sheet was missing, or read the other one.
- The members of a new or edited PivotTable's rows, columns and report filters stand in Excel's order:
  numbers, texts in the Region's language, TRUE and FALSE, blank (`memberOrder`); a member that a
  Refresh finds comes last, as in Excel. Acceptance (`pivot-members.test.ts`): `the members of a new
PivotTable are in order`.
- A member of a field is a value, as in Excel's cache, not the text a cell shows (decision 2026-12-31;
  until then the shown text, so that "007" and 7 were confused and three mends gave wrong totals):
  a number by its amount to 15 digits, a text without regard to case, TRUE, FALSE or blank. 7 is one member
  in any number format, and texts that differ only in case are one, named as the first of them is
  written; "007" and 7, TRUE and the text "TRUE", or "East" with and without a space behind, are two.
  Making, Refresh, slicers and the saved records place a row in the same member
  (`memberKey`, `packages/xlsx-gateway/src/glad/pivot-members.ts`).
  - Each field has one number format: the file's (`pivotField` or `cacheField@numFmtId`), else that of
    the first number in its source. It makes a caption where one is shown: slicers, report filters,
    charts, label filters, and the item a report filter or GETPIVOTDATA names. The cells of the
    PivotTable hold the number itself, with the field's format, and TRUE or FALSE as a text.
  - A field with a date or time format is saved with `<d>` members, to the second as Excel does, when
    all its numbers are days Excel knows; other numbers are `<n>`, logical values `<b>`, blanks `<m/>`.
    `sharedItems` says of which kinds the values of every field are, one not laid out too, whose values
    the records have. A new PivotTable whose source got a member after it was laid out is saved without
    records, and Excel reads the source when it opens the file. A field in the layout that is also
    counted or summed is marked as both.
    In a workbook that counts from 1904 `<d>` is converted, and date groups and timelines count from
    there too.
  - What Excel wrote stays as it is: a Refresh or a slicer adds members, never changes one. A field
    laid out in which a file mixes `<d>` and `<n>` is refused, as both can be the same number here,
    and so is a new member in a field with error values (`<e>`).
  - A file saved by GladOffice before (`refreshedBy="gladoffice"`; since then "GladOffice") holds
    captions as texts. At a Refresh or slicer a text member that no text cell equals, but a number or
    logical value in the source shows, becomes that value and is saved so. Where two members are one
    value now, Refresh is refused with the field's name: to join them would move a filter.
  - Size: 450 lines in the core and the editor. Acceptance: `pivot-members.test.ts`,
    `pivot-patch.test.ts`, `pivot-definition.test.ts`, `new-pivot.test.ts` (`a number and a text code
that looks like it`). To be opened in Excel before it is merged.
- After Edit PivotTable, by the dialog or the assistant, its slicers show the members that are shown and
  its timelines no range. A panel goes when the new layout has nothing for it: its field was taken out,
  or the PivotTable is the file's, whose new definition is read after a save. Undo brings it back. The
  assistant is registered once, so the panels are read live (`apps/sheets/src/renderer/app/live-state.ts`).
- Edit PivotTable, Refresh and a slicer write only cells of the old and the new layout
  (`replacePivotCells`, `apps/sheets/src/renderer/workbook-ops.ts`). Anything else where the
  PivotTable grows refuses the change, a formula also when it shows an empty text. Until 2026-12-26 a
  layout with more columns and fewer rows emptied the cells below its new columns, and such a formula
  was written over.
- A slicer, a timeline and a refresh that finds a new member lay out anew a PivotTable with no column
  field, or with one, whether new or the file's (`applyGrownPivotOutput`,
  `apps/sheets/src/renderer/workbook-ops.ts`). With one, the row above the header keeps the captions
  of the value and the field. With two or more, or with several row fields in one column, the message
  says to refresh in Excel.
- A sum of no rows is an empty cell after Refresh and a slicer, as in Excel and in a PivotTable just
  made. A column stays, empty, when a slicer of the row field leaves it no value; Excel takes it out at
  its next refresh.
- The save of the file's PivotTable writes what a refresh or a slicer gave it into its own parts
  (`patchPivotParts`, `packages/xlsx-gateway/src/glad/pivot-patch.ts`): the new members, which are
  hidden, the lines and the area. All else in the two parts stays byte for byte, and Excel still
  rebuilds the records on opening. A slicer on a report filter that shows one member takes over from
  it, also in the cell above the PivotTable. What a value or label filter takes out gets no mark, as in Excel.
  Where the parts have no place for a change (new dates beside date members, a field without a list
  of its items) only the area is written. A slicer drawn in Excel is not changed with it.
- Refresh All leaves out the PivotTables of a deleted sheet.
- Not offered until the file is opened again: a slicer or timeline on one of its report filters.
- Acceptance (unit): `a new PivotTable reads as its file will`, `what a refresh finds is kept by a
new PivotTable` (`packages/xlsx-gateway/tests/pivot-definition.test.ts`); `PivotTable members`
  (`packages/xlsx-gateway/tests/pivot-members.test.ts`); `a slicer on a new
PivotTable filters it, on screen and in the file`, `Edit PivotTable lays a new PivotTable out anew,
and the file has it once`, `Refresh of a new PivotTable takes a region its source has since`, `Undo
takes the slicer back, then the PivotTable, which no command finds any more`, `GETPIVOTDATA reads a
new PivotTable`, `the assistant is told of a new PivotTable`, `Subtotal beside a PivotTable or in its
source is refused before it writes`, `a PivotTable reads its source sheet by any name, not the sheet
that took the old one`, `Delete, Clear All and Sort leave the cells of a PivotTable, and a whole one
can be cleared`, `members that differ only in case are one, on screen, after Refresh and in the
records`, `after Edit PivotTable its slicer shows what is shown, or goes with its field`, `rows inserted in the
source of a new PivotTable on another sheet are read by Refresh and the file, and Undo takes them back`,
  `rows inserted in the source of the file's PivotTable go into its definition and its cache once`, `a
definition that comes after rows were inserted reads the moved source` (the save alone:
  `packages/xlsx-gateway/tests/structural-pivot-source.test.ts`; the CLI: `rows go into the source of a
pivot, a subtotal does not`, `packages/cli/tests/xlsx-trial-ops.test.ts`), `a PivotTable is not
laid over the report filters of another one` (the CLI: `addPivot refuses to lie over the report filters
of one before it in the batch`, `packages/cli/tests/xlsx-trial-ops.test.ts`), `Refresh All
leaves out a PivotTable whose sheet was deleted`, `a PivotTable with a column field` (`is filtered by a
slicer of either field and shown whole again`, `takes a new member at Refresh, unless a cell beside
it is in use`, `keeps the message with two of them`), the save alone
  (`packages/xlsx-gateway/tests/pivot-patch.test.ts`), `a PivotTable laid out anew` (`leaves the cells
beside it that neither layout has`, `is refused over a formula that shows an empty text`), `a function kept from the first render reads and
changes the panels there are now` (`apps/sheets/tests/live-state.test.ts`), `a new PivotTable refuses a cut and a sheet copy`
  (`apps/sheets/tests/new-pivot.test.ts`), `Refresh and Undo follow the moved output`,
  `two PivotTables move independently with their report filters` (`apps/sheets/tests/pivot-source-rows.test.ts`).

### The formula bar's height

- The formula bar is as high as its text needs, up to 124 px, so a text it has room for shows no
  scroll bar beside it, whatever height the browser gives a line (`formula-bar-autosize.ts`).

### Browser tests

`e2e/web/sheets-formulas.spec.ts`: `the formula bar has no scroll bar beside one line or a few`.

`e2e/web/sheets-screen.spec.ts`: `Page Break Preview shows the pages of a landscape file and
follows a filter`, `Find and Replace All find an accent stored as its own character`, `Paste
says that the browser refuses the clipboard, and pastes nothing`, `a sheet renamed quickly at its
tab is not left in a drag`, `selected numbers show Average, Count and Sum in the status bar`, `the
button of each of three tables opens its own values, and the choices hold side by side and in the
saved file`, `rows deleted by their headers leave the rows a table's filter hides, whichever table
was selected last`, `an inserted row in a table undone on a sheet with its own filter leaves both
filters, and the file saves`.
