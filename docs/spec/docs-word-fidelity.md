<!-- SPDX-License-Identifier: Apache-2.0 -->

# Docs: showing Word files faithfully

How the Docs editor shows constructs of real Word files that a 500-file render comparison
against LibreOffice (`tools/docs-fidelity`, run `s500`, 2026-11-24) found wrong. Word is the
reference; LibreOffice only where it agrees with Word. Each rule names its tests; the fixtures
are small hand-written XML, never corpus files.

## 1. Body text next to an anchored SmartArt or chart

A paragraph whose runs hold an anchored SmartArt (`dgm:relIds`) or chart (`c:chart`) **and**
text keeps the text. The text is shown and laid out as the paragraph's own line(s); the
drawing floats at its anchor offset (`wp:positionH`/`wp:positionV`), as Word does. An inline
drawing keeps its place in the flow.

Tests (`packages/docx-engine/tests/smartart-anchor-text.test.ts`):

- `an anchored SmartArt keeps the paragraph text as stray runs`
- `an anchored SmartArt alone in its paragraph floats at its anchor offset`
- `an anchored chart keeps the paragraph text and floats at its anchor offset`

## 2. Fields: SET and SYMBOL

- `SET name value` defines a bookmark value and shows nothing, in Word and LibreOffice alike.
  Its cached result is not drawn.
- `SYMBOL code \f font` shows the character `code` (decimal, or hex with `\h`/`0x`) in `font`
  (`\s size` in points), like Word. A Symbol-font private-use code (`F020`-`F0FF`) maps as the
  `w:sym` element does.

Tests (`packages/docx-engine/tests/fields-set-symbol.test.ts`):

- `SET field shows no result`
- `SYMBOL field renders its character in its font`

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

Tests:

- `apps/docs/tests/paragraph-breaks-tab.test.ts`: `a table breaks before itself when its first
cell paragraph has pageBreakBefore, direct or from its style`
- `apps/docs/tests/paragraph-breaks-tab.test.ts`: `a page break before an inline picture with no
text breaks the page before the picture`
