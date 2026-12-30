<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs pagination: a page made of pieces

How the slicer (`packages/docs-core/src/pagination-slices/`) counts a page and what it tells the
drawing. The rules that say where Word breaks stay where they are (docs-word-fidelity.md 4, 5, 9).

## Why pieces

With a page as one interval of the flow and its fill as one running total of text, notes and a
repeated header, these had no right answer:

1. Beside a floating table that goes on over pages and repeats its header, table and text need
   different places on the page: the table stands below its header, the text beside it at the top.
   One window cannot show both, so the last lines of the page were on no page.
2. A footnote that does not fit pushed its line to the next page. Word begins it and goes on below
   a separator on the next page.
3. Footnotes of tables: text beside a floating table used up the room of its notes; a row cut over
   two pages counted all notes on the first; every page of a table with a note kept room for the
   separator.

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

On the canvas the header is repeated inside the table, which so reaches further down beside the
text. Where that header is not drawn, in the measured flow and the preview's copies, a margin of its
height below the table (`--tblp-header`) keeps the text wrapped as far.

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

Kept from before: `footnoteExtraPx` in a block's height. It is only read as "the notes of this
block", and taking it out would touch every consumer without mending anything.

Columns: notes and tables count in the column that holds the mark, and `tables` is written in
one-column pages only.

## Known limits

- A heading kept with a table counts the table's first row alone, so a repeated header may stay with
  the heading while its first body row moves.
- Sometimes Word leaves a line on its page although not one line of its footnote has room, and prints
  the whole note on the next page (corpus 06 of apps/docs/tests/pagination-corpus, which has no
  compatibility mode, and one file seen in mode 15). In other files it moves such a line, as is done
  here. What decides is not known, so corpus 06 begins its second page one paragraph early.
- "Keep lines together" of the style Footnote Text is not read: such a note is cut as well.
- The mark of a page turn inside a row of several cells has no place for notes on the canvas; print,
  preview and PDF show them.

## Acceptance

`packages/docs-core/tests/page-pieces.test.ts`:

- `text beside the last part of a floating table begins at the top of the page, the rows below the header`
- `a floating table that ends inside a line of the text beside it is shown whole`
- `text beside a floating table leaves the room of its footnotes`
- `a footnote without room goes on on the next page after its last line that fits`
- `a footnote longer than a page takes pages of its own`
- `a cut row draws each footnote on the page of its mark's line`
- `only the pages with a mark keep room for the separator`
- `a row longer than a page whose footnotes fill one ends`
- `the space after a paragraph takes no room from its footnote`
- `the repeated header is read where a table moved down the page has it`
- `random layouts: every line, row and note once, each page within its room`

`apps/docs/tests/footnote-beneath-text.test.ts`:

- `a floating table that ends below the text beside it ends the page text`

`e2e/web/docs-print-text.spec.ts`, on the printed sheets:

- `Docs prints every word once beside a floating table that repeats its header`, the same over
  three pages and with footnotes in its rows
- `Docs prints every word once where sections of every two directions meet at footnotes that go on on
the next page`
