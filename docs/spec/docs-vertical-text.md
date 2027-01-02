<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs vertical text

A section with `w:textDirection` `tbRl`, `tbRlV` or `btLr` fills its pages sideways: lines run
down the page's text area and stack from the right edge (`btLr`: from the left).

## How it is paged and drawn

- Columns fill equal bands from top to bottom before turning the page. A column break advances
  to the next band. The column rule runs horizontally across the middle of the gap.
- Blocks are measured as they are drawn: upright, with lines as long as their band is high.
  A block's width is its room in the flow. A band or page can end between two lines.
  Each band has the full width of the text area. Nothing is measured as horizontal
  text, as an engine gives upright lines another size and with some fonts other line ends. The
  canvas, print and PDF export use the same measure, so page breaks follow the machine's fonts.
- A block is drawn as a box as tall as that line, moved to its place on the page. In the flow it
  keeps **exactly its measured room**, also where it runs over a page end, so everything after it
  stands where it was measured. After horizontal text or a picture it also keeps the space above it that
  it was measured with. The canvas hides every gap after a vertical paragraph during measurement,
  including consecutive gaps when the paragraph spans three or more pages,
  so their margins collapse just as they do on the sheets, even after the breaks move.
  The shortened sheets of a long document (docs-pdf-export.md, Speed) leave the same rooms free.
- A sheet shows its own blocks only, and of a paragraph that runs over a page end only its own
  lines, clipped at the measured edge between two lines. Boxes are never stretched. A box is taller
  than its room in the flow, so the sheets of the horizontal sections of such a document hide the
  vertical blocks too.
- What floats is no vertical text: a floating picture or text box keeps its own direction and
  stands at its offsets from the page's text area, on the page of the paragraph it hangs from.
  Offsets from the page or the margin stay as they are.
- A paragraph with words of its own beside a floating box is vertical text. Its box keeps its own
  direction and place across the page, whole on the page where the paragraph begins.
- A top-and-bottom text box takes its own width in the sideways flow and keeps its text horizontal.
  It stands at its turn in the text instead of at a fixed page offset.
- A table stands sideways like the text. Its width and column grid run down the page.
  On the canvas and the sheets, alignment and indent still use the width across the page,
  even for the first table in the document.
  Its rows take up space across the page. On the sheets a row without room moves whole to the
  next page. A row longer than a page continues at each cell's own line end unless it holds
  footnotes and common line edges are close enough to break there. Without a shared edge,
  the cells break separately and a long note starts beside the fragment containing its mark.
  A repeated header stands beside the continued rows, at the edge where the lines begin. It takes
  no space above them.
- A section with another text direction than the one before it starts on a new page, whatever its
  start type.

- On the canvas the page gap stands after a vertical paragraph that runs over a page end, never
  inside it, and is drawn higher, at the page end. The paragraph's lines from there on are drawn on
  the next page, beginning at its first line's place, and take the caret and typed text there. The
  first line begins at its first character in the text, also where a later run on it has a taller
  font box, such as a space in another font (test: a line starts at its first text). The gap takes
  no space of its own from the measured flow: the spaces of its two neighbours count once, as
  without it. The same holds for a paragraph in a column (docs-columns.md).
  A page cut inside a vertical table also leaves a gap after it, so the following line starts on
  the page where the table ends.

- Line-end stops, squeezed punctuation and the words and spaces of justified Latin text are measured
  along the vertical line, and again once a block first stands upright. A sheet shows vertical text to the
  paper's edge at the lines' end, so that a stop of any size that hangs there is printed.
- Vertical text has no automatic gap between Latin and East Asian characters (`text-autospace`):
  Chromium paints the character after an upright number beside its place. Horizontal boxes in it
  keep the gap.
- The up and down arrow keys move the caret along the line, the left and right ones to the next
  line. One press reaches the first line of the next page at the same distance down the line
  when a vertical paragraph crosses a page, including inside a run of Hebrew or Arabic.
  The search measures each glyph at most once. macOS turns the keys into commands of horizontal
  text ("move down") before Chrome, Edge and Safari see them, so on a Mac the editor moves the caret itself.

## Footnotes

What Word does: the footnotes of a vertical page are vertical text themselves. They stand along the
end of the page's text area, the left edge for lines from the right, and the separator is a vertical
line between them and the body. In a section with columns whole notes are shared out over equal
bands, and a note without room goes on on the next page. Microsoft does not describe this; the
source is the comparison with Word's own pages in jade-core's pull request
["Match Word footnote placement in vertical sections"](https://github.com/jade-rs/jade-core/pull/1856)
(separators within half a point of Word's), read on 2026-12-25. It was not checked in Word here.

What GladOffice does, alike on the canvas, on the sheets and in the PDF (the counting is that of
text across, docs-page-pieces.md):

- In a section with columns each band has the notes of its own marks at its own end, with a separator of its own, and
  they take room from that band alone. The rest of a long note goes on in the next band, then on
  the next page. There they stand at the band's end under `beneathText` too.
- A note is measured as it is drawn: vertical, with lines as long as the body's. Its thickness is the
  room it takes from the body, with the separator's.
- The notes of a page stand at the end of its text area: at the left edge, for `btLr` at the right
  one. Under `beneathText` they follow the text's last line, including in canvas page gaps and
  on the last page. The separator stands beside them, two
  inches long.
- A paragraph line stays on the page when each footnote it marks can begin there, in order.
  Only the last note can be split; it can leave the paragraph's last line alone on the next
  page. For a paragraph longer than a page, orphan control
  checks only the first two lines before placing it.
- A note that outgrows the space beside its mark is cut between two of its lines, takes
  whole pages while it needs them, and its end takes room from the next page of its section. There
  the separator is as long as the lines, like Word's continuation separator. After the
  section's last page the rest gets pages of its own.
- The text goes on beside the end of such a note as far as there is room: a paragraph is divided
  there, and a table row, a picture or a heading with its next lines that has no room goes one page further.
  If the end of a note leaves no room for a repeated table header, it gets a page of its own.
- Endnotes in a vertical last section are vertical text on the canvas and sheets, after the last line.
  A long entry continues on later pages at measured line breaks, with the separator only at the start.

## Known gaps

- On the canvas a vertical table is not divided at a page end: its rows run on across the page's edge.
- In vertical text, spaces, digits or Latin letters outside fields still prevent stops from hanging.
  The stop goes to the next line with the character before it.
- Safari, text from the right (`vertical-rl`): in the lines of a paragraph that the canvas carries over
  to the next page (`.page-gap-tail`), WebKit draws the caret off its place, mirrored by twice the
  sideways shift. Text and selection are drawn in their place, and a click finds the right
  character. Where such a line stands inside another `span` (a font size of its own),
  `getClientRects()` has the same wrong sign.
- Continuous section changes involving vertical columns start a new page.
- Unequal vertical columns use equal band heights.

## Acceptance

Unit (`apps/docs/tests/shrink-view.test.ts`): `vertical justification pulls a word down the line and keeps it there`.

Unit (`apps/docs/tests/vertical-text-pages.test.ts`):

- `a paragraph that runs over a page end keeps its whole room, so what follows it stays in place`
- `a paragraph over several pages gives back on the canvas what each page is filled further than it is high`
- `each page shows only its own lines of a paragraph that runs over its end`
- `a vertical paragraph is measured as it is drawn: its width is its room, its line edges are the cuts`
- `a paragraph with floating drawings is no vertical text and keeps its drawings on its page`
- `a vertical paragraph keeps the space above it that it was measured with, whatever stands before it`
- `a paragraph with words of its own beside a box is vertical text, its box on its first page`
- `a paragraph-relative band leaves its own place between vertical lines`
- `a continuous section with another text direction starts on its own page`
- `ArrowLeft crosses a vertical page cut in one press at the same height`
- `Shift+ArrowLeft lands at the same height inside a reversed run`
- `ArrowLeft across a vertical page cut never lands inside an emoji`
- `on a Mac the arrows in vertical text go along the line and to the next line`
- `consecutive page gaps after a vertical paragraph leave the same page breaks as print`
- `the line after a long vertical table starts on its last page on the canvas`
- `a canvas gap inside a vertical table shows its page’s note once`
- `a vertical table keeps its Word column widths down the page`
- `vertical tables keep their alignment and indent on the canvas and sheets`
- `a vertical table moves a row whole and divides an overlong row between lines`
- `a note longer than its page goes on on the next pages, and its end takes room from the text`
- `the end of a note that leaves no room for the repeated header gets its own page`
- `the end of a note stays in its section and takes pages of its own at the end of the text`
- `a footnote starts beside its mark when only part of it fits`
- `a line with two marks moves until both notes can begin beside it`
- `orphan control reads only the first two lines before placing an overlong paragraph`
- `the space below a paragraph whose note goes on does not open the next page`
- `no pass resumes on the page that shows the rest of a note`
- `the notes of each band stand at its own end, on the last canvas page too`
- `a band that goes on inside a table repeats its header beside the rows`
- `the notes stand at the end of the text area, as high as the lines are long`
- `the last paragraph keeps its room without the room of its notes`
- `a paragraph is not shown on the page after its last line, though its note needs room`
- `one paragraph crosses two bands per page with only one canvas page gap`
- `vertical lines fill the upper band, the lower band and the next page`

`page-band-textbox.test.ts`: `a top-and-bottom box in vertical text keeps its horizontal words and its own width`.

`svelte-pagination-preview.test.ts`: `a vertical table repeats its header beside the continued rows without lowering the text`.

`table-row-split-merged.test.ts`: `a long vertical row continues each cell at its own line edge`.

`vertical-notes-random.test.ts`:

- `random vertical text and its footnotes stand once, each page within its room` covers 3,000 layouts of paragraphs, tables with short and overlong rows and whole boxes, with short and long notes, page breaks and kept blocks.
- `random vertical text in columns: each band has its notes at its own end, within its room`
- `a footnote longer than a page starts beside its mark in a row without common line edges`
- `a long vertical row leaves room for a footnote on its last line`
- `vertical cells with different line heights keep each footnote on its mark's page`

`last-page-footnotes.test.ts`: `a vertical note that began on an earlier page shows its end on the
last page`.
`a vertical canvas endnote shows only its page fragment with the endnote mark`.

`pagination-controller.test.ts`:

- `beneathText follows the last vertical line on each canvas page`
- `a vertical endnote stands beside the last canvas line`
- `a long vertical endnote continues at line edges on full canvas pages`

E2E (`e2e/web/docs-print-text.spec.ts`): `Docs prints every word once in a document with vertical
text`: paragraphs that run over page ends, landscape pages, Chinese without spaces, Chinese and Japanese with
stops that hang at the ends of lines (counted by their ink, as their boxes have no length), a paragraph longer than two pages,
lines from the left, a picture and a text box over the text, a table, paragraphs with space above them
after horizontal text and after a picture, many such paragraphs (shortened sheets), a paragraph with words of its own beside a text box,
footnotes (also on landscape pages, beside lines from the left, on the document's last page, half a page long,
longer than two pages with and without text after them, and long enough to leave the next paragraph no
room beside their end), two columns after one without a page break, and two columns with notes, also with one longer than a page.
With footnotes, their words stand on the sheets once and in order, and the canvas has each page's notes
at the same place. A stop that hangs stands behind its own line's end, so it never lies on the notes
beside the text or on their separator (stops that hang, and footnotes; from the right and from the left).
Each of them also looks at every vertical line on every sheet: within the page's margins, from its
first letter on, about as thick as its font is high, and over no other line, and that no stop
or bracket lies on the next character. Words that are all
there can still be squashed or clipped. Save for the known gaps, the canvas shows each line on the
same page and at the same place as the sheets, also after typing on a paragraph's second page.
`Docs prints every word once where sections of every two directions meet at` `footnotes` and `footnotes that go
on on the next page`: horizontal, `tbRl` and `btLr` sections, each after each, with a noted paragraph at every border.
`Docs arrow keys in vertical text go along the line and to the next line, not to the next page`,
also `… on a Mac`.
`late-fonts.spec.ts`: `Docs Print of vertical text right after opening shows every word once, though a
font is on its way`.
`Docs canvas and print count the same vertical pages after a late font moves the breaks`:
spaced paragraphs keep the words written to the file, and the settled canvas and preview have
the same number of pages.
