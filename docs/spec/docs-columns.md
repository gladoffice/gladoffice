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
  column 1 of the next page from the last column, without a blank break line.
- Every line is shown exactly once. A paragraph that moves on whole (no room for two
  lines at a column bottom) is placed again in the next column, which can be shorter
  than the paragraph when the region opens low on the page: there it splits like any
  other paragraph instead of running past the column bottom. With unequal widths the
  paragraph's lines in a column are its lines at that column's width (a ColWrapTable
  when the DOM has another width, such as the last pass's head/tail split), so
  `10-columns` keeps 6 sidebar lines on page 1 and starts page 2 with "week intervals
  starting in January.", as Word does.

## Canvas

The pagination engine (`computeSectionedSlicesF2`) cuts the flow into pages, column
regions and columns. The editing canvas paints those columns for every multi-column
document, whether its columns are equal or not: each block keeps its place in the one
stacked flow and gets the column's width plus a translate onto its column slot
(`columnLayoutSpecs`). The canvas never uses one CSS multicol box for the whole
document. Such a box balanced all pages' text into one pair of columns, so column 1
of a two-page document ran from page 1 across the gap between the papers into page 2,
while page 2 began in column 2 (owner check against Word, 2026-11-03).

A paragraph that has been moved into a column would take a page gap inside it along. So where
such a paragraph runs over a page end, the gap stands after the paragraph and is drawn at the
page end, and the paragraph's lines from the cut on are drawn at the top of the next page's
first column (at the right in a right-to-left section).

**A paragraph cut between two columns of one page** (2026-12-31). The slicer already says where:
each column of a page has its window of the flow (`PageSlice.regions`), with Word's rules for
widows, kept lines, breaks, notes and whole tables in it. The canvas only draws that, and decides
nothing: the paragraph stays one element in the column of its first line, and the lines from a
column's start on are drawn in that column, by the same decoration as the lines after a page end
and between the bands of vertical text (`page-gap-tail`). Every cut of a paragraph, by a column or by a page,
begins one such part, so a long one may run over several columns and pages.

- `columnPlaces` gives each column's window and its place on the page; `columnLayoutSpecs` places
  the blocks by it and `buildPrintPageGaps` the parts.
- The parts are moved by relative position alone: line breaks, heights and what is measured stay
  as they are, so a pass cannot answer itself. Clicks, selection, find marks and tracked changes
  are on the text itself and go with it.
- A drawn part is its start, its end and its shift, and is drawn anew when any of them changes. An
  edit inside a cut paragraph always lays it out again, also when its height stays; what is typed at
  its end stands in the last part at once (2027-01-01).
- A part begins with all of its first line: also a picture or a note mark before the line's text.
- Right-to-left text in columns of two widths: the float that narrows some of its lines stands at
  their left, so the shift leaves its width out, in print too (`splitIndent`).
- Up and Down go from the last line of one part to the first of the next, and back, at the same
  place in the column (`page-gap-nav.ts`). Hidden text is no place to stop; a space goes with the
  direction of the letters before it. Within a part the browser moves the caret: a page gap further
  down is not the next line while a line of the part stands between, which only the lines' own boxes
  tell, as a point beside them belongs to no paragraph or to another one. What is looked for at the
  caret's x is looked for inside its column: the space that ends a justified line hangs over the edge
  (2027-01-01).
- Not yet: columns of different widths over several pages. Each cut there changes line breaks, and the
  canvas stops measuring after six passes (`widthPassGate`), so some paragraphs keep other lines than
  print, and the words after them stand elsewhere. A paragraph over three such columns is wrapped
  again for two of them only. The shading and the borders of a cut paragraph stay with its first lines on the canvas. A protected
  block and a table are never cut by a column there.
- Budget: 300 lines of code with the tests' helpers not counted; nothing new is loaded or measured
  beyond one position for each cut.

The page preview, print and PDF export use the same column regions.

Sections with `w:sep="1"` or `w:sep="true"` draw a black 0.5 pt rule in
the middle of each column gap, spanning that section's column area on the page.
The editor and preview/PDF use the same separator geometry. Explicit unequal
widths also apply when `w:equalWidth="false"`. Balancing samples paragraph lines
inside the closing region, even if no current column boundary crosses them,
and selects the smallest common height that fits all columns.

## Acceptance

- E2E `docs-pagination.spec.ts`: `a two-column document fills column 1 then column 2
on every page, and column 1 continues on the next page`, and `a paragraph that runs over a
page end in the second of two left-to-right columns goes on in the first` (also right-to-left).
- E2E `docs-columns.spec.ts`: `the canvas has every word where print has it` (columns of one and of
  two widths, right to left, balanced, a paragraph over several columns, kept lines, a table and a
  column break; no word stands in the margin or over another), `caret, typing, selection and tracked
changes work across the cut`, `Down goes on line by line from the start of a line in a middle
column` (left-aligned and justified), `what is typed in a paragraph cut by a column stands in the columns`
  and `a picture that begins the first line of a later column goes with it`.
- Unit `apps/docs/tests/pagination.test.ts`: `computeSectionedSlicesF2 — multi-column
flow` (filling, page turns, column breaks, balancing at a continuous section end, no
  balancing at the document end) and the `columnLayoutSpecs` placements.
- `apps/docs/tests/pagination-parity.test.ts`: `22-two-columns` takes one page, as in
  Word (`pagination-corpus/baseline-word.json`).

- `10-columns keeps Word column widths and the manual sidebar break`.
- `10-columns balances the three-column section at Word line starts`.
- `10-columns draws Word separator rules in the editor and PDF sheet`.
- `10-columns starts the manual sidebar without a blank first line`.
- `10-columns keeps every line of the sidebar column: page 2 starts at Word's "week intervals starting in January."`.
- `no line is lost at the bottom of a column` and `no line is lost at the bottom of a
narrow column: its lines come from the narrow wrap`.
