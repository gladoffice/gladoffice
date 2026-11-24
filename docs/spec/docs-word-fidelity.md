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
