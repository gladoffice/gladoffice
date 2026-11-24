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

<!-- Sections 3 onwards are filled in by the fix that lands them. -->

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
