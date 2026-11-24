<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs: showing Word files faithfully

How the Docs editor shows constructs of real Word files that a 500-file render comparison
against LibreOffice (`tools/docs-fidelity`, run `s500`, 2026-11-24) found wrong. Word is the
reference; LibreOffice only where it agrees with Word. Each rule names its tests; the fixtures
are small hand-written XML, never corpus files.

## 1. Body text next to an anchored SmartArt or chart

A paragraph whose runs hold an anchored SmartArt (`dgm:relIds`) **and** text keeps the text
(display only, like the text beside an anchored text box: the block stays protected and saves
byte-identical). The text is laid out as the paragraph's own lines with its indent, alignment
and style. The diagram sits at its anchor (`wp:positionH`/`wp:positionV` offsets):

- `wp:wrapNone` (or behind text without a wrap): it floats over the text at its offset.
- `wp:wrapSquare`/`wrapTight`/`wrapThrough` in a single-column section: it floats to the
  column side with less room, at its edge distance and vertical offset, and the text wraps
  beside it, as in Word.
- otherwise (`wrapTopAndBottom`, multi-column): the text comes first, the diagram below it.

A paragraph whose only content is the SmartArt renders as before. Charts: section 8.

Tests:

- `packages/docx-engine/tests/anchored-drawing-text.test.ts`: `an anchored SmartArt keeps the
  paragraph text as stray runs`, `an anchored SmartArt alone in its paragraph floats at its
  anchor offset`, `a SmartArt without text beside it renders as before`
- `packages/docs-core/tests/word-fidelity-render.test.ts`: `a square-wrapped SmartArt floats
  beside its paragraph text`, `a wrapNone SmartArt overlays its paragraph text, which keeps
  its line`

## 2. Fields: SET and SYMBOL

- `SET name value` defines a bookmark value and shows nothing, in Word and LibreOffice alike.
  Its cached result is not drawn.
- `SYMBOL code \f font` shows the character `code` (decimal, or hex with `\h`/`0x`) in `font`
  (`\s size` in points), like Word. A Symbol-font private-use code (`F020`-`F0FF`) maps as the
  `w:sym` element does.

- A paragraph whose only field result is empty (a lone SET) is an empty line, not a chip.

Tests:

- `packages/docx-engine/tests/fields-set-symbol.test.ts`: `SET field shows no result`,
  `SYMBOL field renders its character in its font`
- `packages/docs-core/tests/word-fidelity-render.test.ts`: `a paragraph holding only a SET
  field is an empty line, not a chip`

## 5. Footnotes

- **Style.** A note entry is laid out with its paragraph's style (`w:pStyle`, usually
  `FootnoteText`), else Normal: its size, line spacing, space before/after and indents
  (`w:ind` left, hanging or first line; a direct `w:ind` on the note paragraph wins). A
  style without its own font takes the document default font (`w:rPrDefault`), as in Word,
  not the editor's fallback face. The entry text is black (`auto`), like Word.
- **Character styles.** A note run's `w:rStyle` applies to that run (the `Hyperlink` style
  inside a note is blue and underlined); the run's own properties win over its style.
- **Place.** Footnotes sit inside the text area, at its bottom: the separator row and the
  entries end at the bottom margin line, on every page, the document's last page included.
  The separator is Word's: a black rule 2 in long (clamped to the column).
- **Tracked deletions.** A note whose text is a tracked deletion (`w:delText`, its reference
  deleted with it) is not an empty entry: its text is shown struck through, as Word's
  markup view does; the note's editable text holds the live text only.

Tests:

- `packages/docx-engine/tests/note-styles.test.ts`:
  `a note run takes its character style (Hyperlink is underlined and blue)`,
  `a run's own properties win over its character style`,
  `a note keeps the direct indent of its paragraph`,
  `a tracked-deleted note keeps its text, struck through`
- `packages/docs-core/tests/note-style.test.ts`:
  `the note style's hanging indent is resolved`,
  `a direct note indent wins over the style`,
  `a note style without a font takes the document default font`
- `apps/docs/tests/note-indent.test.ts`: `a note entry draws its hanging indent`
- `apps/docs/tests/last-page-footnotes.test.ts`:
  `the last page's footnote area ends at the bottom margin line`,
  `the anchored footnote area draws each entry in its own style`

## 6. OMML equations

- **Display or inline.** An `m:oMathPara` is a display equation, and so is a paragraph
  whose only content is a bare `m:oMath`. A bare `m:oMath` next to any text of its
  paragraph, even a space, is inline: it flows with that text.
- **Alignment.** A display equation is placed by `m:oMathParaPr/m:jc`: `left` and
  `right` as given, `center` and `centerGroup` (the default) centred; the paragraph's own
  `w:jc` does not move it.
- **Everywhere.** A display equation inside a table cell (or another nested paragraph) is
  kept and drawn as math, aligned by its `m:jc`.

Tests:

- `packages/docx-engine/tests/math-display.test.ts`:
  `oMathPara jc sets the display equation's alignment`,
  `a bare oMath next to text in its paragraph is an inline run`,
  `a display equation inside a table cell is kept`
- `apps/docs/tests/math-display-align.test.ts`:
  `a display equation is drawn at its m:jc alignment`,
  `a display equation inside a table cell is drawn as math`

<!-- Sections 3 onwards are filled in by the fix that lands them. -->

## 4. Page, column and section breaks

- **Page break before, in a table.** `w:pageBreakBefore` on the first paragraph of a table's
  first cell (set directly or through the paragraph's style) breaks the page before the whole
  table, as Word does (`tdf89377`). A page break before set on any other cell paragraph is
  ignored, like a `w:br w:type="page"` inside a cell.
- **Page break before a picture.** A paragraph that holds only a page break and then an inline
  picture (`[w:br w:type="page"][w:drawing]`, no text) starts the picture on the next page
  (`tdf112342`). The engine models it as the picture block's `pageBreakBefore`; pagination reads
  that flag from the parsed block, since the picture's element has no paragraph attributes.
- **Column break inside a paragraph.** A `w:br w:type="column"` with text before and after it
  splits the paragraph: the text before stays in its column, the text after opens the next
  column (the next page from the last column, or in a one-column section), as Word does
  (`tdf166553`, `tdf153964_numberingAfterBreak14`). Only a column break with no text after it
  moves the next paragraph; one with no text before it moves the whole paragraph
  (`docs-columns.md`).
- **A section without `w:type` starts a new page** (next page is the default), also when the
  sections before it hold no content and a continuous section sits between them: the
  block-less leading sections keep page 1 and the section opens page 2 (`fdo81380`).

Tests:

- `apps/docs/tests/paragraph-breaks-tab.test.ts`: `a table breaks before itself when its first
cell paragraph has pageBreakBefore, direct or from its style`
- `apps/docs/tests/paragraph-breaks-tab.test.ts`: `a page break before an inline picture with no
text breaks the page before the picture`
- `apps/docs/tests/pagination-column-breaks.test.ts`: `a column break inside a paragraph moves
the text after it to the next column`, `from the last column the column break turns the page`,
  `in a single-column section the column break turns the page`, `measureBlocks reports a column
break with text on both sides as an inner cut, not a break after the paragraph`
- `apps/docs/tests/pagination-section-starts.test.ts`: `a final section without a type after a
continuous section starts a new page`, `continuous sections all the way keep the first content
on page 1`

## 8. Charts

- An anchored chart (`wp:anchor`) that shares its paragraph with plain text (no field) keeps
  the text as the paragraph's own lines, like a SmartArt (section 1): it floats to its column
  side beside the text (square or tight wrap), over it (`wrapNone`), or below it. The text is
  no longer drawn as a caption under the plot; a caption field (SEQ) still is.
- An inline chart sits where its paragraph's alignment puts it: left by default, centred or
  right for `w:jc` (direct, else the paragraph style's). The chip border is hover chrome only.
- The chart-space fill (`c:chartSpace/c:spPr` solid fill, theme colours and `lumMod`/`lumOff`
  applied) fills the chart area, and the title takes its text colour.

Not yet: 3-D charts (`c:bar3DChart`, `c:view3D`) draw as 2-D; a lone anchored chart without
text keeps its flow place; series and axis text colours inside the plot.

Tests:

- `packages/docx-engine/tests/anchored-drawing-text.test.ts`: `an anchored chart keeps the
  paragraph text and floats at its anchor offset`, `a chart-space fill and title colour are
  read`, `an inline chart follows its paragraph alignment`
- `packages/docs-core/tests/word-fidelity-render.test.ts`: `an anchored chart beside its
  paragraph text floats to its column side`, `an inline chart is left-aligned unless its
  paragraph is centred or right-aligned`, `a chart draws its chart-space fill and title colour`

## 9. Multi-column sections, floating tables and table rows

- **A floating table shown in flow keeps its X.** A `w:tblpPr` table that the editor renders in
  the text flow (no room for text beside it, or taller than a page) still starts at its numeric
  `w:tblpX`: from the paper edge for `w:horzAnchor="page"`, else from the text column. It may
  reach into the left margin (never past the paper edge), and the distance it moves left is
  added to its spill allowance on the right, so a table wider than the text column keeps its
  `w:tblW` as Word does (`tdf109053`).

Tests (`apps/docs/tests/float-table-page-x.test.ts`):

- `a wide floating table anchored to the page starts at its tblpX and keeps its width`
- `a margin-anchored floating table in flow moves by its tblpX`
- `a table without tblpPr keeps its plain width cap`
