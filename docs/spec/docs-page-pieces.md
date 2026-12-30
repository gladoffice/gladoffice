<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs pagination: a page made of pieces

How the slicer (`packages/docs-core/src/pagination-slices/`) counts a page and what it tells the
drawing. The rules that say where Word breaks stay where they are (docs-word-fidelity.md 4, 5, 9).

## What was wrong

A page was one interval of the flow, `{ start, end }`, and its fill one running total
(`usedInCol`) into which text, notes and a repeated header were all added. Four faults follow:

1. Beside a floating table that goes on over pages and repeats its header, table and text need
   different places on the page: the table stands below its header, the text beside it at the top.
   One window cannot show both, so the last lines of the page were on no page.
2. A footnote that does not fit pushed its line to the next page. Word begins it and goes on below
   a separator on the next page.
3. Footnotes of tables: text beside a floating table used up the room of its notes; a row cut over
   two pages counted all notes on the first; every page of a table with a note kept room for the
   separator.
4. An anchored box taller than the rest of its column moves with its whole paragraph; Word leaves
   the first lines and moves the box alone.

## The model

- **The text of a page stays an interval**, `start` to `end`. All readers of the two stay right.
- **`notes`**: the pieces of footnotes on the page, `{ block, mark?, fromPx, toPx, onward? }`: which
  mark of which measured block, which part of the note, and whether it goes on from the page
  before. The slicer decides them; drawing looks nothing up by the flow Y of a mark. A block whose
  marks could not be matched with its notes has one piece without `mark`, all its notes together.
- **`tables`**: the pieces of floating tables that cannot be drawn with the text,
  `{ block, from, to, y, repeatHeader? }`: the rows from flow Y `from` to `to`, whose first stands
  `y` px down the page, below its header. Written only where one window does not do: the last part
  below a repeated header (that page has no `repeatHeader` itself, the text begins at its top), and
  a table that ends below the text beside it.
- **`hides`**: the blocks whose floating tables the text's window leaves out, because a piece
  shows them: on the page of the piece and on every later one the table still reaches in the flow.

On the canvas the table and the text beside it are one flow, so the table's last part is set down by
the header's height (`--tblp-header`, a margin above the part) and the text needs nothing.

The slicer keeps for the open column only what stands in it: `used` (text and repeated header),
`notes` (its pieces) and `tableEnd` (how far down floating tables reach). Nothing is subtracted.
`room` is computed from them:

    notesPx(more) = sum of the pieces' heights + more
    limit(more)   = column height − (notesPx(more) > 0 ? notesPx(more) + separator : 0)
    fits(h, more) = used + h ≤ limit(more), and tableEnd ≤ limit(more) when more > 0

so the separator exists exactly on pages with a note, a floating table's notes take the text's
room, and a note marked in the text cannot come to lie on the table.

## Notes

- `place(h, marks)` puts a line, a row or a part of a row on the page with the notes marked in it.
  A note that has no room is cut after its last line that has (`lineEndsPx`, measured as it is
  drawn; the same for text across and vertical text). The rest is `rest`, and the page is full.
- A line stays when it fits with the notes before its last one whole and the first line of its last
  one. This is the rule vertical text already had (docs-vertical-text.md, Footnotes).
- The next page of the section begins with `rest` in its `notes`; a rest longer than a page takes
  pages of its own, without text. A block that has no room above a rest goes one page further.
- A row cut cell by cell ends each part where its lines, and the notes marked in those lines, have
  room. A mark belongs to a line of a cell (`NoteBand.at`), not to a flow Y. In a vertical merged
  cell the note counts with the row its mark stands beside.
- In sections of several columns no note goes on on the next page: each is placed whole, as before.

## What it replaces

- `pageNoteSepPx`, `noteRest`, `noteLinePx`, `cutNotes`, `runNotesOn`'s estimate and the
  `besideNote` flag of `flow.ts`; `chargedNotes`, `headerNotes` and the rest-of-notes sum of
  `place-table.ts`; its `bands`/`room` loop for vertical rows; `noteBandHeights`' `need`.
- `PageSlice.noteOverPx` and `runOnNotes` (`pagination-vertical.ts`): cutting the notes a second
  time while drawing.
- The search by `pageAt` in `pageFootnotesOf` (`document-layout.svelte.ts`).

Kept: `footnoteExtraPx` in a block's height. It is only read as "the notes of this block" and
taking it out would touch every consumer without mending anything.

Columns: notes and tables count in the column that holds the mark, as before, and `tables` is
written in one-column pages only.

## Known limits

- A heading kept with a table counts the table's first row alone, so a repeated header may stay with
  the heading while its first body row moves.
- "Keep lines together" of the style Footnote Text is not read: such a note is cut as well.
- The mark of a page turn inside a row of several cells has no place for notes on the canvas; print,
  preview and PDF show them.

## Order of work

1. The new slicer stands beside the old one, chosen by the constant `PAGE_PIECES`
   (`pagination-slices.ts`). Both run on the same measured blocks; breaks may differ only where a
   page of the old one has one of the faults.
2. Preview, print, PDF and canvas draw `notes` and `tables`.
3. Faults 1, 2, 3, then 4: the anchor paragraph's lines are placed like any text and its box is a
   piece of the page after.
4. The old slicer, the constant and the fields above go.

## Acceptance

`packages/docs-core/tests/page-pieces.test.ts`:

- `text beside the last part of a floating table begins at the top of the page, the rows below the header`
- `a floating table that ends inside a line of the text beside it is shown whole`
- `text beside a floating table leaves the room of its footnotes`
- `a footnote without room goes on on the next page after its last line that fits`
- `a footnote longer than a page takes pages of its own`
- `a cut row draws each footnote on the page of its mark's line`
- `only the pages with a mark keep room for the separator`
- `random layouts: every line, row and note once, each page within its room`

`apps/docs/tests/footnote-beneath-text.test.ts`:

- `a floating table that ends below the text beside it ends the page text`

`apps/docs/tests/`: the preview draws a table piece below its header with the text beside it at the
top, and hides that table in the text's windows.
