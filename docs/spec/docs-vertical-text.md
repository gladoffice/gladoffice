<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs vertical text

A section with `w:textDirection` `tbRl`, `tbRlV` or `btLr` fills its pages sideways: lines run
down the page's text area and stack from the right edge (`btLr`: from the left).

## How it is paged and drawn

- Blocks are measured as they are drawn: upright, with lines as long as the page's text area is
  high. A block's width is its room in the flow, and the edges between its lines are where a page
  may end; the flow is cut into pages by the text area's width. Nothing is measured as horizontal
  text, as an engine gives upright lines another size and with some fonts other line ends. The
  canvas, print and PDF export use the same measure, so page breaks follow the machine's fonts.
- A block is drawn as a box as tall as that line, moved to its place on the page. In the flow it
  keeps **exactly its measured room**, also where it runs over a page end, so everything after it
  stands where it was measured. After horizontal text or a picture it also keeps the space above it that
  it was measured with. The sheets take these rooms from their own measurement, which has no page
  gaps: a gap keeps the margins on its two sides from collapsing, so the canvas may have others.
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
- A table stands sideways like the text, its columns as wide as its words ask, as a cell's width in
  the file would be the thickness of its row.
- A section with another text direction than the one before it starts on a new page, whatever its
  start type.

- On the canvas the page gap stands after a vertical paragraph that runs over a page end, never
  inside it, and is drawn higher, at the page end. The paragraph's lines from there on are drawn on
  the next page, beginning at its first line's place, and take the caret and typed text there. The
  gap takes no space of its own from the measured flow: the spaces of its two neighbours count
  once, as without it. The same holds for a paragraph in a column (docs-columns.md).

- A stop that hangs at a line's end, and the squeezed punctuation of a full line, are measured along
  the vertical line, and again once a block first stands upright. A sheet shows vertical text to the
  paper's edge at the lines' end, so that a stop of any size that hangs there is printed.
- Vertical text has no automatic gap between Latin and East Asian characters (`text-autospace`):
  Chromium paints the character after an upright number beside its place. Horizontal boxes in it
  keep the gap.
- The up and down arrow keys move the caret along the line, the left and right ones to the next
  line; a page gap is in the way of neither. In Safari the up and down keys go to the next line, as
  the browser has it.

Known gaps:

- On the canvas a vertical table is not divided at a page end: its rows run on across the page's edge.
- On the canvas a page gap between two paragraphs keeps their spaces from collapsing while the next
  layout is measured, in every document. Where the page breaks have moved, as when a font arrives
  late, a page may so end some lines earlier than on the sheets, and the canvas may count a page more.
- In a vertical paragraph with spaces, digits or Latin letters no stop hangs at a line's end: it goes
  to the next line with the character before it.
- Vertical text in two or more columns is laid out as horizontal text.

## Acceptance

Unit (`apps/docs/tests/vertical-text-pages.test.ts`):

- `a paragraph that runs over a page end keeps its whole room, so what follows it stays in place`
- `a paragraph over several pages gives back on the canvas what each page is filled further than it is high`
- `each page shows only its own lines of a paragraph that runs over its end`
- `a vertical paragraph is measured as it is drawn: its width is its room, its line edges are the cuts`
- `a paragraph with floating drawings is no vertical text and keeps its drawings on its page`
- `a vertical paragraph keeps the space above it that it was measured with, whatever stands before it`
- `a paragraph with words of its own beside a box is vertical text, its box on its first page`
- `a continuous section with another text direction starts on its own page`

E2E (`e2e/web/docs-print-text.spec.ts`): `Docs prints every word once in a document with vertical
text`: paragraphs that run over page ends, landscape pages, Chinese without spaces, Chinese and Japanese with
stops that hang at the ends of lines (counted by their ink, as their boxes have no length), a paragraph longer than two pages,
lines from the left, a picture and a text box over the text, a table, paragraphs with space above them
after horizontal text and after a picture, many such paragraphs (shortened sheets), a paragraph with words of its own beside a text box.
Each of them also looks at every vertical line on every sheet: within the page's margins, from its
first letter on, about as thick as its font is high, and over no other line, and that no stop
or bracket lies on the next character. Words that are all
there can still be squashed or clipped. Save for the known gaps, the canvas shows each line on the
same page and at the same place as the sheets, also after typing on a paragraph's second page.
`Docs arrow keys in vertical text go along the line and to the next line, not to the next page`.
`late-fonts.spec.ts`: `Docs Print of vertical text right after opening shows every word once, though a
font is on its way`.
