<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs vertical text

A section with `w:textDirection` `tbRl`, `tbRlV` or `btLr` fills its pages sideways: lines run
down the page's text area and stack from the right edge (`btLr`: from the left).

## How it is paged and drawn

- Blocks are measured as horizontal ones whose line is as long as the page's text area is high,
  and the flow is cut into pages by the text area's width. The canvas, print and PDF export use
  the same page breaks.
- A block is drawn as a box as tall as that line, moved to its place on the page. In the flow it
  keeps **exactly its measured room**, also where it runs over a page end, so everything after it
  stands where it was measured. After horizontal text or a picture it also keeps the space above it that
  it was measured with. The sheets take these rooms from their own measurement, which has no page
  gaps: a gap keeps the margins on its two sides from collapsing, so the canvas may have others.
  The shortened sheets of a long document (docs-pdf-export.md, Speed) leave the same rooms free.
- A sheet shows its own blocks only, and of a paragraph that runs over a page end only its own
  lines. Engines space upright lines a little wider or closer than the horizontal ones that were
  measured, so a box is drawn at the width of its measured room. A box is taller than its room in
  the flow, so the sheets of the horizontal sections of such a document hide the vertical blocks
  too.
- What floats is no vertical text: a floating picture or text box keeps its own direction and
  stands at its offsets from the page's text area, on the page of the paragraph it hangs from.
  Offsets from the page or the margin stay as they are.
- A paragraph with words of its own beside a floating box is vertical text. Its box keeps its own
  direction and place across the page, whole on the page where the paragraph begins.
- A table stands sideways like the text, its columns as wide as its words ask, as a cell's width in
  the file would be the thickness of its row.
- A section with another text direction than the one before it starts on a new page, whatever its
  start type.

- Known gap: on the canvas the page gap still stands inside a vertical paragraph that runs over a
  page end. Print and PDF export are not touched by it.

## Acceptance

Unit (`apps/docs/tests/vertical-text-pages.test.ts`):

- `a paragraph that runs over a page end keeps its whole room, so what follows it stays in place`
- `each page shows only its own lines of a paragraph that runs over its end`
- `a paragraph with floating drawings is no vertical text and keeps its drawings on its page`
- `a vertical paragraph keeps the space above it that it was measured with, whatever stands before it`
- `a paragraph with words of its own beside a box is vertical text, its box on its first page`
- `a continuous section with another text direction starts on its own page`

E2E (`e2e/web/docs-print-text.spec.ts`): `Docs prints every word once in a document with vertical
text`: paragraphs that run over page ends, landscape pages, a paragraph longer than two pages,
lines from the left, a picture and a text box over the text, a table, paragraphs with space above them
after horizontal text and after a picture, many such paragraphs (shortened sheets), a paragraph with words of its own beside a text box.
Each of them also looks at every vertical line on every sheet: within the page's margins, from its
first letter on, about as thick as its font is high, and over no other line. Words that are all
there can still be squashed or clipped.
