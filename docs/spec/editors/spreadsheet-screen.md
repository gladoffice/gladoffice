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

### Numbers typed in the grid library's panels

- A number, percentage or date typed in a panel of Univer (conditional formats, data validation, the
  filters, and every number field elsewhere) is read by the function that reads one typed in a cell
  (`typedText`), and shown as the Region writes it. The rule or filter, and the file, hold the plain
  number. Univer's fields read English notation only: `2,5` became 25 or 0, a validation rule was
  refused, and a filter hid every row (hand test, 2026-12-24).
- What is typed stays as typed while the field has it. A date becomes its serial number, as Excel
  stores it. A formula keeps English notation, as in a cell.
- A percent sign is a hundredth in a field of plain numbers. In one that counts in per cent already
  (a colour scale's, data bar's or icon set's limit, the top ten) it is the field's unit: `50%` is 50.
- A filter condition holds a number where numbers are compared: is equal to, is not equal to,
  greater, less, between. Every other condition (text contains, text is exactly, …) holds the text
  as typed.
- One module does it, loaded with the first panel (`apps/sheets/src/renderer/panel-numbers.ts`): it
  gives the library's number field its reader. The filter panel's plain text field takes the
  module's own field instead, for the conditions on numbers
  (`patches/@univerjs%2Fsheets-filter-ui@0.25.1.patch`).
- The filter's list of values has the numbers by size, whatever text their format or the Region makes
  of them; Univer sorted the texts, so 30 stood before 1,5 (the same patch).
- A filter of a file keeps what the file wrote, and is saved with it. One case is read as a number:
  a greater or less condition with a plain number in the Region's notation, never a date, as an
  older version saved `2,5` and such a condition with a text hides every row. An equal condition of
  a file may mean a text or a code (`1-2-2020`).
- Acceptance (unit, `apps/sheets/tests/panel-numbers.test.ts`): `a number field reads what is typed
as a cell does and shows the Region's decimal`, `a field that counts in per cent takes a percent
sign as its unit`, `Data Validation takes a decimal comma and keeps the plain number`, `a filter
condition with a decimal comma hides the smaller numbers only`, `the rule list writes a rule's
number as the Region does`, `a filter read from a file compares sizes with its number and keeps
every other text as written`.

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

- Refresh, Edit PivotTable, slicers and timelines work on what the file held when it was opened, so
  a PivotTable made since needs the workbook saved and opened again. The message after making one
  says so; until 2026-12-24 it promised them after the save alone.

### Browser tests

`e2e/web/sheets-screen.spec.ts`: `Page Break Preview shows the pages of a landscape file and
follows a filter`, `Find and Replace All find an accent stored as its own character`, `Paste
says that the browser refuses the clipboard, and pastes nothing`, `a sheet renamed quickly at its
tab is not left in a drag`, `selected numbers show Average, Count and Sum in the status bar`.
