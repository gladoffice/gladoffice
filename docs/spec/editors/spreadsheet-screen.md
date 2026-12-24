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

### Browser tests

`e2e/web/sheets-screen.spec.ts`: `Page Break Preview shows the pages of a landscape file and
follows a filter`, `Find and Replace All find an accent stored as its own character`, `Paste
says that the browser refuses the clipboard, and pastes nothing`, `a sheet renamed quickly at its
tab is not left in a drag`.
