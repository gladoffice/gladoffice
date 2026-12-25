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
- Acceptance (unit, `apps/sheets/tests/clipboard-refused.test.ts`):
  `a refused clipboard is said, and nothing older is pasted`.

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

### The filter of a file's table

- It cannot be changed yet, as a save does not write it. The panel's Confirm says so in a notice; a
  line at the foot of the window alone looked as if filtering were broken.
- Only a sheet's first table shares the sheet's filter. The button of every other table, and of one
  made since the file was opened, is that of Univer's tables, whose choice no save reads: until
  2026-12-24 it hid rows that came back with the file. It is refused in the same words.
- Acceptance (unit): `a filter of a file's table that cannot be changed says so where it is seen`
  (`apps/sheets/tests/table-filter-notice.test.ts`), `a choice in the button of a table that no save
writes is refused where it is made` (`apps/sheets/tests/table-filter-choice.test.ts`).

### Statistics in the status bar

- Selected numbers show Average, Count and Sum, or whichever statistics are ticked in the status
  bar's menu. Univer shows all but Count only when it is told how many of the cells are numbers, so
  the ticks choose among what it would show and never take a value from it; until 2026-12-24 the
  number was withheld unless Numerical Count was ticked, and only Count appeared.
- Acceptance (unit, `apps/sheets/tests/status-bar-stats.test.ts`): `three numbers show the ticked
statistics, whichever they are`.

### A new PivotTable

- Refresh, Refresh All, Edit PivotTable, slicers, timelines, GETPIVOTDATA and the assistant work on
  a PivotTable made since the file was opened as on one of the file, before and after a save. It
  lives in the edit journal alone: each command reads its definition from there
  (`apps/sheets/src/renderer/sheet-pivots.ts`,
  `packages/xlsx-gateway/src/glad/pivot-definition.ts`) and writes what it changed back there, so
  the save writes it once and Undo takes the change and then the PivotTable back. Until 2026-12-24
  they needed the workbook saved and opened again.
- The same limits hold: its cells are not edited, and on its sheet and the sheet of its source no
  row, column or cell is inserted or deleted. The refusal says why and what helps: another sheet or
  a copy of the data. Until then a row inserted above it was accepted, and the save wrote the
  PivotTable at its old cells. Subtotal, which inserts rows, is refused before it writes: beside a
  PivotTable of the file, or in its source, it wrote its totals over the data.
- A PivotTable, new or the file's, reads its source sheet whatever the sheet is called now, also when
  another sheet has taken the old name (`pivotSourceSheetId`). Until 2026-12-25 it said that the
  sheet was missing, or read the other one.
- Texts of a field that differ only in case are one member, named as the first of them is written, as
  in Excel; "007" and 7, or "East" with a space behind and without, are two. Making, Refresh, a slicer
  and the saved records place a row in the same member (`packages/xlsx-gateway/src/glad/pivot-members.ts`).
  At Refresh a cell that is no member's text goes to the one with the same number, such as 7 shown as
  7.00 since, or the same text without the spaces around it: "007" or "East " typed since joins 7 or
  "East" until the PivotTable is laid out anew.
  Until 2026-12-25 "East" and "east" were two rows, and Refresh wrote the sum of both in each.
- After Edit PivotTable, by the dialog or the assistant, its slicers show the members that are shown and
  its timelines no range. A panel goes when the new layout has nothing for it: its field was taken out,
  or the PivotTable is the file's, whose new definition is read after a save. Undo brings it back. The
  assistant is registered once, so the panels are read live (`apps/sheets/src/renderer/app/live-state.ts`).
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
that took the old one`, `members that differ only in case are one, on screen, after Refresh and in the
records`, `after Edit PivotTable its slicer shows what is shown, or goes with its field`, `Refresh All
leaves out a PivotTable whose sheet was deleted`, `a function kept from the first render reads and
changes the panels there are now` (`apps/sheets/tests/live-state.test.ts`), `rows do not move and
the sheet is not copied under a new PivotTable, as under a file's`
  (`apps/sheets/tests/new-pivot.test.ts`).

### Browser tests

`e2e/web/sheets-screen.spec.ts`: `Page Break Preview shows the pages of a landscape file and
follows a filter`, `Find and Replace All find an accent stored as its own character`, `Paste
says that the browser refuses the clipboard, and pastes nothing`, `a sheet renamed quickly at its
tab is not left in a drag`, `selected numbers show Average, Count and Sum in the status bar`.
