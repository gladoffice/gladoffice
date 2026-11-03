<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs text columns

Sections with `w:cols` (column count, `w:space`, `w:equalWidth="0"` with `w:col`
widths and gaps, `w:bidi` right-to-left order) are laid out in columns the way Word
lays them out:

- On every page, text fills column 1 to the bottom of the page's text area, then
  column 2, and so on. After the last column the next page starts again in column 1.
- Columns are balanced only where Word balances them: when a continuous section break
  closes the columns mid-page. A column break (`w:br w:type="column"`) or a page
  break inside that region turns balancing off. The end of the document does not
  balance: the last page fills column 1 first.
- A column break moves the text after it to the top of the next column, or to
  column 1 of the next page from the last column.

## Canvas

The pagination engine (`computeSectionedSlicesF2`) cuts the flow into pages, column
regions and columns. The editing canvas paints those columns for every multi-column
document, whether its columns are equal or not: each block keeps its place in the one
stacked flow and gets the column's width plus a translate onto its column slot
(`columnLayoutSpecs`). The canvas never uses one CSS multicol box for the whole
document. Such a box balanced all pages' text into one pair of columns, so column 1
of a two-page document ran from page 1 across the gap between the papers into page 2,
while page 2 began in column 2 (owner check against Word, 2026-11-03).

The page preview, print and PDF export use the same column regions.

Not yet supported: the line between columns (`w:sep`).

## Acceptance

- E2E `docs-pagination.spec.ts`: `a two-column document fills column 1 then column 2
on every page, and column 1 continues on the next page`.
- Unit `apps/docs/tests/pagination.test.ts`: `computeSectionedSlicesF2 — multi-column
flow` (filling, page turns, column breaks, balancing at a continuous section end, no
  balancing at the document end) and the `columnLayoutSpecs` placements.
- `apps/docs/tests/pagination-parity.test.ts`: `22-two-columns` takes one page, as in
  Word (`pagination-corpus/baseline-word.json`).
