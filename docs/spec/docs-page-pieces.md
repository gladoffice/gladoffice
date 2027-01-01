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
  below a repeated header (that page has no `repeatHeader` itself, the text begins at its top), a
  table that ends below the text beside it, and every part of a table that is cut or moved. In a
  section of columns they are pieces of their column.
- **`hides`**: the blocks whose floating tables the text's window leaves out, because a piece
  shows them: on the page of the piece and on every later one the table still reaches in the flow.
  Of two floating tables side by side, the second stays beside the first when that page has it whole
  and it has no footnotes. A longer one begins on the page the first ends on, later than in the flow:
  then the pages it has in the flow leave it out too.

On the canvas the header is repeated inside the table, which so reaches further down beside the
text. Where that header is not drawn, in the measured flow and the preview's copies, a margin of its
height below the table (`--tblp-header`) keeps the text wrapped as far.

The slicer has one open page (`openPages` in `pages.ts`), and a paragraph, a table or a floating
table only asks that page for room and puts itself there. Four rules (2026-12-31) keep it from the
states that lost lines and notes:

1. **One queue for the notes.** What waits, waits in one list, in the order of the marks, however
   many notes it is; each page takes from its head what has room. No note can replace another.
2. **Every turn asks again.** The room of a page is known when the page is open: a first page, a
   page of another section and one that begins with the rest of a note have less. So nothing that was
   found to fit is carried over a turn.
3. **Own heights, not the last answer.** The canvas is measured with the changes the pass before
   made (rows filled up at a cut, floating tables moved, text moved behind them). The slicer takes
   these off (`splitExtra`, `dyAppliedPx`, `carryAppliedPx`) and places a block by what the page
   holds. A layout that reads its own last answer may swing between two for ever. For
   the canvas and for the preview the text is measured in one state (`.measuring-natural`), the gaps
   hidden and the room of the repeated rows kept, so a line beside a split table wraps as it is drawn.
4. **One division.** Each part of a floating table that is cut, moved or longer than the text beside
   it is a piece, in columns also. Canvas, preview, print and PDF draw these pieces and divide
   nothing again; the preview leaves out pages it does not show, but never the space
   (`.page-float-carry`) that puts the text behind a cut table.

Two things follow from the second rule:

- **What a pass may keep** of the one before (`resumeAt`) is a page whose beginning does not depend on
  the first changed block. It depends on the blocks before it, on its first one, and on what those
  look ahead to: a run of kept paragraphs with the block behind it, however many pages before the
  change it begins; what follows an empty paragraph or a floating table. A page in columns that was
  laid out again for a footnote also depends on all it could have held.
- **An empty page is not always the best there is.** A row that must not be cut and is higher than the
  first page of its section, but not than the next one, leaves the first page empty.

The room for `more` px of notes beside those the page has:

    foot(more) = notes on the page + more, and the separator if that is over 0
    room(more) = page height − foot(more) − top of the region − used in the column

and a note may begin only if none waits and it stays below the text of every column and below every
floating table.

## Notes

- `place(h, marks)` puts a line, a row or a part of a row on the page with the notes marked in it.
  A note that has no room is cut after its last line that has (`lineEndsPx`, measured as it is
  drawn; the same for text across and vertical text). The rest waits, and the page
  takes no other note.
- A line stays when it fits with the notes before its last one whole and the first line of its last
  one. This is the rule vertical text already had (docs-vertical-text.md, Footnotes).
- The next page of the section begins with what waits in its `notes`; a rest longer than a page takes
  pages of its own, without text. A block that has no room above a rest goes one page further.
- A row cut cell by cell ends each part where its lines, and the notes marked in those lines, have
  room: those of all its cells down to there, as they wait in one queue. A mark belongs to a line of a cell (`NoteBand.at`), not to a flow Y. In a vertical merged
  cell the note counts with the row its mark stands beside.
- Notes stand below all columns of the page, over its whole width. A note marked in a later column
  finds the earlier ones already full to the foot: the page is then laid out again from its start,
  in a table from the row that opened it, with that room kept free, at most half the page; what is
  longer goes on on the next page.
- Endnotes follow the text as lines of the last section: also from column to column, and cut between
  two lines at the end of a page. They begin below the text and the floating tables of their column;
  the slicer says where (`endnotesY`), as a table that moved or was cut stands elsewhere than in the
  flow.

Kept from before: `footnoteExtraPx` in a block's height. It is only read as "the notes of this
block", and taking it out would touch every consumer without mending anything. Comparing two passes
uses the height without it (`domHeight`).

## Known limits

- A floating table in columns is laid out again from its first row, not from the row that opened the
  page. After half of the turns a document may take, no page is laid out again, and a footnote of a
  later column then begins on the next page.
- Of two floating tables side by side that both go on over pages, the canvas cuts only the first, at
  the page ends of both; print, preview and PDF show each row once, the second table from the page on
  which the first ends.
- Two rare cases of the random documents, about one in 100,000 each, without a loss: a floating table
  of one row is cut on a first page that is lower than the next, which would hold it; the note of a
  row's second cell begins a page after its mark when a note of the first cell fills the page.
- In a section of columns a floating table that is placed from the margin or the page, not from the
  text, stands as far from the edge of its column: a part in the second column may lie beside the paper.
- Endnotes in columns of different widths are measured in the narrowest; on the canvas itself they
  stand in one block after the text, in print, preview and PDF in their columns. Nor does the canvas
  cut a floating table where a column ends.
- A heading kept with a table counts the table's first row alone, so a repeated header may stay with
  the heading while its first body row moves.
- Sometimes Word leaves a line on its page although not one line of its footnote has room, and prints
  the whole note on the next page (corpus 06 of apps/docs/tests/pagination-corpus, which has no
  compatibility mode, and one file seen in mode 15). In other files it moves such a line, as is done
  here. What decides is not known, so corpus 06 begins its second page one paragraph early. Looked at in
  Word's PDFs of the office corpus, 2026-12-31: the file in mode 15 (bug65649) marks its note in a
  paragraph that is kept whole and with the next, and the note goes over although three more paragraphs
  follow on the page. A missing compatibility mode does not decide it alone: another file without one
  moves the last line of a page for its note (BackgroundReport, page 45 to 46), but that page had no
  note yet, while corpus 06 has twelve. No file of a mode below 15 was found that has notes on the page
  and room for the line alone. A probe in Word would settle it: corpus 06 with modes 12, 14 and 15,
  each with and without earlier notes on the page.
- "Keep lines together" of the style Footnote Text is not read: such a note is cut as well.
- The mark of a page turn inside a table within a cell has no place for notes on the canvas; print,
  preview and PDF show them.

## Words beside an anchored text box

A paragraph with one anchored text box and words of its own is an ordinary paragraph: its words are
edited, found and tracked like any others, and the box is drawn and edited from the
run that holds it (2027-01-01).

- **The model: the unseen drawing made visible.** The engine reads a drawing it cannot show as a run
  among the words (`docInlineImage`), and saving, the merge of edited words, tracked changes, Enter,
  copy and settling carry it. Such a run gets its text box (`Run.image.box`,
  `packages/docx-engine/src/glad/box-in-text.ts`); in the editor it is `textboxes` on the node, as on a
  locked block, and `boxRead`, the box as its XML has it. Not taken: two nodes for one paragraph (saving,
  settling and block numbers would each have to put them together again).
- **What stays a locked block** (`docProtected` with `strayRuns`): several boxes or a group, a box placed
  from the page or the margins, a picture or WordArt as the box, tracked changes or comments in the box, a
  box that is itself inserted or deleted with Track Changes, a page break in the paragraph, and a box
  that text runs round but that is turned or does not stand before the words. Also a paragraph that is off
  the line grid, as its box would lose the grid with it.
- **Saving.** An opened paragraph that is not changed keeps its bytes. An edit of the words leaves the
  box's run as it is. An edit of the box (text, size, fill, outline, wrap, rank, place) is written into
  its drawing by the same patches as a locked block's (`convert/box-xml.ts`), and into nothing else:
  rank, clearance and side stay as they are in the file unless they were changed. That happens where
  any paragraph becomes runs, so in a table cell too, and a box that text runs round is written first.
- **Track Changes** records the words and a box put in or taken out. A change of the box or of its text
  is not recorded, as on a locked block: a box that changed twice would be two drawings.
- **Drawing.** In front of or behind the text it takes no room, a square one floats at its side, a
  top-and-bottom one is a band across the column. It does not take the paragraph's indents.
- **Format.** The text in the box has the box's own styles, never those of the paragraph around it. A locked
  block had that because it stands beside the paragraphs and inherits from the page alone; a box among
  words stands inside its paragraph. So all inheritance ends at the box (`all: initial`), and each rule that
  formats the page also formats the box (`doc-style-box-css.ts`). What only the page or a section sets, such
  as the language or the line grid, still comes in. The test asks that no computed style in the box differs
  from that of the same box in a locked block.
- **Beside a float of another paragraph** a paragraph with a box in front of or behind the text begins below
  the float, as the locked block did: text does not flow on both sides of a float here yet, so the box would
  cover words that stay clear of it in Word (`5c73e81c7692`).
- **Pages.** A paragraph whose text runs round its box, or above and below it, is not cut at a page or
  column end: box and words stay together, as in a locked block. One with the box in front of or behind
  the text is cut like any other.
- **Printed sheets and HTML export** are written as HTML and read again, and HTML ends a `<p>` at a block
  inside it: the words after the box fell out of their paragraph and lost its width, so a column cut them
  off. On a sheet the box is therefore held by an `applet`, to the parser a scope of its own and to browsers
  an unknown element; in an export such a paragraph is a `<div>`.
- **Typing while the box is selected** puts the text behind it, never in its place.

**Known limit: the box never turns the page alone.** Where a top-and-bottom box has no room, Word keeps
the paragraph's first lines and puts the box at the top of the next column
(`31-newsletter-layout.docx`: three lines stay, 2 pages; here 1 page). It is the only file of the corpus
with such a box beside words. The slicer would have to place the box as a piece that is not cut, with
the lines above it left behind: about 90 lines, not built (decision 2027-01-01).

**Known limit: what ordinary text does wrong, these words do too.** Spaces at the end of a line are drawn past
the margin, which shows when they are underlined (`e23d74c93f95`: the line leaves the page; Word ends it at
the margin). A locked block drew no such spaces.

`apps/docs/tests/box-among-words.test.ts`:

- `a paragraph with a %s text box that is only opened and saved keeps its bytes`
- `an edit of the words keeps the %s box, its anchor, its wrap and its text`
- `Enter before the words keeps the box once`
- `a box deleted with Track Changes on is a tracked run`
- `an edit of the text in the box changes only that text`
- `a new picture in the box is saved with its bytes`
- `wrap, fill, size and place of the box are saved`
- `an edit in the box with Track Changes on is one box with its new text`
- `an edited box cut and pasted into a table cell keeps its edit`
- `only what was changed of the box changes in its drawing`
- `a box put on the other side is there when the file is opened again`
- `words typed before a box that text runs round stay editable`
- `arranging the selected words leaves a box outside the selection alone`
- `a letter typed while the box is selected goes behind it`
- `a page end does not cut the words that run round a box`
- `two boxes, a box placed from the page, a turned one and one off the line grid stay a locked block`
- `find, export, arrange and compare still see the text in the box`
- `the words beside a %s box are in their paragraph on a printed sheet and in an HTML export`

`e2e/web/docs-print-text.spec.ts`: `Docs prints every word once in a document of two page widths: a text box
among the words, beside them, over them or as a band`

`e2e/web/docs-box-in-text.spec.ts`:

- `the text of a box does not take the format of a heading`, and of a style with a format of its own, and of
  a paragraph with its own lines, side and direction; each also on a line grid

## The property

Over any document: every line, row, line of a cut cell, footnote and endnote is on exactly one page, in
order and whole; nothing stands below the room of its page; a note begins on the page of its mark or
goes on from there; kept rows and forced breaks hold; no page is blank without a reason; the layout
settles; and after an edit a pass that goes on in the middle makes the pages of a whole one. It is
checked on what the drawing reads (windows, `tables`, `hides`, `notes`, `rowSplits` by the windows
their style rules name, the way the canvas moves the text behind split tables), not on drawn pixels:
the print tests below do that.

`apps/docs/tests/page-pieces-random.test.ts` holds it over 3,000 documents of fixed seeds and over the
smallest documents that once broke it. The documents (`tests/helpers/random-pages.ts`) mix
paragraphs, tables with kept, repeated, unbreakable and cut rows, floating tables, columns, breaks,
sections with pages of other heights, footnotes in all of these, and endnotes. A failure prints the
smallest document that still fails. After a change of the slicer run many more:
`GLADOFFICE_RANDOM_PAGES=100000 bunx vitest run page-pieces-random` in `apps/docs`, about five minutes.

## Acceptance

`apps/docs/tests/page-pieces-random.test.ts`: `every line, row and note on one page, whole and in its room`

`apps/docs/tests/document-runtime.test.ts`:

- `Print Preview gives the paragraph mark behind a page break the page the canvas gives it`
- `footnotes are measured again when their font arrives late`

`apps/docs/tests/pagination-preview-prune.test.ts`:

- `the text behind a split floating table stands where the canvas has it, on every page`

`apps/docs/tests/pagination-controller.test.ts`:

- `a pass goes on behind blocks with footnotes that did not change`

`packages/docs-core/tests/page-pieces.test.ts`:

- `text beside the last part of a floating table begins at the top of the page, the rows below the header`
- `a floating table that ends inside a line of the text beside it is shown whole`
- `text beside a floating table leaves the room of its footnotes`
- `a footnote without room goes on on the next page after its last line that fits`
- `a footnote longer than a page takes pages of its own`
- `a short floating table beside one that is cut stays on the page they begin on`
- `a long one goes on beside it from the next page, and is shown once`
- `only the pages with a mark keep room for the separator`
- `a row longer than a page whose footnotes fill one ends`
- `the space after a paragraph takes no room from its footnote`
- `the repeated header is read where a table moved down the page has it`

`apps/docs/tests/footnote-beneath-text.test.ts`:

- `a floating table that ends below the text beside it ends the page text`

`e2e/web/docs-print-text.spec.ts`, on the printed sheets:

- `Docs prints every word once beside a floating table that repeats its header`, the same over
  three pages, with footnotes in its rows and behind another one at the same paragraph
- `Docs prints every word once in two columns above footnotes`, and that a table row is cut over, and
  beside a floating table, and before endnotes
- `Docs prints every word once where sections of every two directions meet at footnotes that go on on
the next page`
