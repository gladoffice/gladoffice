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

## Words beside an anchored text box (a design, not built)

A paragraph that holds an anchored text box and words of its own is one locked block
(`docProtected` with `strayRuns`): its words cannot be edited and no page or column end can cut it.
Word edits the words, and where the box has no room it keeps the paragraph's first lines and puts
the box at the top of the next column (`31-newsletter-layout.docx`: three lines stay, 2 pages; here
1 page). Looked at on 2026-12-31 and stopped before any code: with what is listed below it is more
than the 300 lines it was given, and the words alone would leave the page as it is.

**The model: two nodes for one paragraph of the file.** First the box, a `docProtected` with
`copyOf` and no `docxIndex`, marked as standing beside; then the words, an ordinary paragraph, heading
or list item with the paragraph's `docxIndex`. Everything that reads `textboxes` (the shape tab,
resizing, wrapping, find) goes on with a block of its own, and everything that edits words (tracked
changes, undo, copy, the operations of agents) sees a paragraph. Not taken: the box as an atom in the
paragraph's line (every reader of `textboxes` has to learn a second place), and an editor of its own
for the words inside the block (tracked changes, agents and page ends do not see into it).

1. **Reading.** The engine keeps its block and adds the words as a block, read from the paragraph
   without the runs of its boxes. Only for a paragraph (`w:p`) of the body whose drawings all stand in
   direct runs that hold nothing else. It stays locked with a drawing in a link, a control or a tracked
   change, a revision or comment in the box, a section or page break, a field, or a box placed from its
   line or character.
2. **Saving.** The box is written into the paragraph that stands right behind it. Nothing changed: the
   paragraph's own bytes. Words changed: the merge of an edited paragraph
   (docs-source-roundtrip.md) keeps the box's run in its place. Tried on the 107 files of the fixtures
   and the office corpus with such a paragraph, a word added to each: of 185 paragraphs 115 can be read
   this way, and 114 of these keep the box byte for byte. In one (`a8ae1acd2ef9`) the merge gives up and
   the box is gone, so the writer has to check for the box and put it back. Box changed, moved away or
   deleted: the paragraph is written without its old box runs and with those that stand before it now.
   A box without a paragraph behind it gets one of its own. This rule also holds after Enter at the
   start of the words, where the box stands before the new, empty paragraph.
3. **A box deleted or inserted with Track Changes on** is a tracked run in Word, not a tracked
   paragraph: the writer needs that form for it.
4. **By `docxIndex`** the readers find the words. Those that mean the box have to be told: settling
   changes in the source (`settle-elsewhere.ts`), the text an export leaves out, `find-places.ts`, and
   the block numbers of agents, which count one more.
5. **Drawing.** The box stands before the words without a line of its own: no height for a box in
   front of or behind the text, a side float for a square one, the column's width for top and bottom.
6. **The page.** Such a top-and-bottom box is placed by the slicer like a floating table that is not
   cut. The rule is new: today what floats takes the text beside it along to the next page
   (`placeFloat` turns the page from the text's top), and here the lines above the box stay. The canvas
   can split the paragraph between two columns, as file 31 needs (docs-columns.md, Canvas).

**Looked at again on 2027-01-01, after the column split, and not built:** about 300 lines of source
where 200 were given. Counted from reading the code, not from a trial: the engine's reading 35, the two
nodes 20, saving 70, a tracked box 25, settling 10, the other readers 25, drawing 20, the box and its
words on one page 10; then 80 to 100 for point 6. What the second look adds:

- Saving has a smaller form than point 2. A box changed in place is patched in the whole paragraph's
  bytes, as today, and that is what the words are then merged into. A box deleted or moved away: the
  words are merged into the paragraph without the box's runs. A moved box is written as a paragraph of
  its own, as a pasted one is. For this a `generated` save block has to name the bytes it is merged
  into; today the engine takes the opened paragraph.
- `takeSettled` (`settle-elsewhere.ts`) pairs the blocks by `docxIndex`. Boxes without one would all
  share the key `null`, and one box would get another's attributes: pair them by `copyOf` as well.
- The box has no height where it floats, so a page can end between it and its words. The slicer has to
  keep them together.
- `save-plan.ts` has 997 of its 1,000 lines: part of it moves to a file of its own first.

**A third look on 2027-01-01, with a smaller model, and not built:** about 340 lines where 250 were
given. The model is the atom that was not taken above. The engine already reads a drawing it cannot
show as a run among the words (`docInlineImage`, `data-unseen-drawing`), and saving, the merge of
edited words, tracked changes, Enter, copy and settling already carry it. So points 2 to 4 are nearly
free, one paragraph stays one block with its `docxIndex`, and the run only has to be given its text box
to draw. What it costs instead is the second place for `textboxes`.

- Written and tried: the engine's reading, 50 lines (57 added, 10 removed; commit `6b9f8b6d2c`, branch
  `beta/docs-newsletter2-try-0101`; no test of its own yet). Counted from reading the code: drawing and editing the box in the
  line 85, saving a changed box 25, the readers (find, export, accessibility, comparison, revisions)
  30, the shape tab, resizing, dragging, wrapping and arranging 55, and point 6 90.
- The reading was run on 103 of the same 107 files. It takes paragraphs with one box that is placed
  from its paragraph alone: 47 paragraphs in 43 files. In 21 the box stands over or behind the text, in
  25 text runs beside it, and in one it is a top-and-bottom box: the one of `31-newsletter-layout.docx`.
  122 paragraphs stay locked: several boxes, a group, or a box placed from the page.
- So point 6 changes the pages of no other file there. The gain of the rest is that the words of those
  47 paragraphs can be edited. They are two changes to decide on apart: the words, about 250 lines;
  then the page, about 90.

If it is built, take this model and not the two nodes. The order for whoever builds it: the words in
one change; then 6. Tests to begin with: `a paragraph with a text box that is only opened and saved
keeps its bytes`, `an edit of the words keeps the box, its anchor, its wrap and its text`, `Enter before the words
keeps the box once`, `a box deleted with Track Changes on is a tracked run`, `the box that has no room
begins the next column, and the lines above it stay` (31 gives 2 pages).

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
