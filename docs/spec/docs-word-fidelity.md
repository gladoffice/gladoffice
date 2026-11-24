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

## 3. Watermarks

Word's text watermark is a VML WordArt shape (`v:shape` with a `v:textpath string`, shapetype
136 "plain text", `fitshape`): the string's glyphs are stretched to fill the shape box.

- **Paint.** The shape's paint follows VML's defaults, in any header and in the body:
  - fill: `filled="f"` paints no fill; otherwise `fillcolor`, else the `v:fill color`, else VML's
    default white. `v:fill opacity` (or `o:opacity`) is the fill opacity.
  - a picture fill (`v:fill r:id`, or `type` tile/frame/pattern) cannot be shown: the letters keep
    the shape's `fillcolor` (default white) and, when the shape has no outline, fall back to a light
    silver fill. A picture fill never paints the letters solid black.
  - outline: VML strokes default on (`stroked` absent): `strokecolor` (or `v:stroke color`), else
    black, `strokeweight` (or `v:stroke weight`), else 0.75 pt. `stroked="f"` or
    `v:stroke on="f"` draws none. A picture stroke (`v:stroke r:id`) draws the plain outline.
  - the textpath style gives the font family, bold and italic; `rotation` turns the box about its
    centre.
- **In the body.** A floating (`position:absolute`) shapetype-136 / `fitshape` WordArt shape in the
  body, also inside a run-level or block-level `w:sdt` of the Watermarks gallery, is drawn as the
  same stretched WordArt at its own position: `mso-position-horizontal` and
  `mso-position-vertical` keywords (`left`/`center`/`right`, `top`/`center`/`bottom`) resolve
  against the margin box or the page (`-relative`), the `rotation` applies, and a negative
  `z-index` puts it behind the text. It is display-only and takes no room in the flow. Inline
  WordArt keeps the plain-text approximation.

Tests:

- `packages/docx-engine/tests/watermark-paint.test.ts`:
  - `a header watermark without fillcolor paints VML's default white with a black outline`
  - `a picture-filled header watermark never paints solid black`
  - `stroked="f" and v:stroke on="f" draw no outline`
  - `a body watermark in a Watermarks sdt floats centred on the margin box, rotated and behind the text`
- `packages/docs-core/tests/textbox-wordart.test.ts`:
  - `a WordArt textbox renders the stretched SVG string instead of its paragraphs`
  - `the WordArt SVG carries the outline and fill opacity`

## 7. Drawing shapes

DrawingML shapes, groups and canvases (`wp:anchor` / `wp:inline` with `wps`, `wpg`, `wpc`) and
their VML twins, as Word draws them.

- **Hidden drawings.** A drawing whose `wp:docPr` has `hidden="1"` (or `true`) is not drawn, in the
  body or a header/footer, inline or anchored; its XML is kept and saved back unchanged.
- **Aligned anchors.** `wp:align` in `wp:positionH` (`left`/`center`/`right`, and `inside`/`outside`
  as left/right on a page without mirrored margins) places an anchored text box or shape like a
  picture: against the margin box, the page, or (single-column section) the column. An in-column
  square-wrapped box aligned this way floats at that place, the body text flowing on its wider
  side.
- **Line width and dash.** A line or connector shape draws its own `a:ln w` and `a:prstDash`
  (Word's patterns in line widths: `dash` 4-3, `lgDash` 8-3, `sysDash` 3-1, `dot` 1-3, `sysDot`
  1-1 and the dash-dot mixes), in the `a:ln` colour (scheme colours included) before the style's
  `a:lnRef`. A box thinner than its stroke grows about the line's centre so the stroke is not cut,
  and a line no taller than its stroke is drawn level.
- **Groups and canvases.** Children of a group (`wpg:wgp`, nested `wpg:grpSp`) map through each
  group's `chOff`/`chExt` onto its `off`/`ext`, sizes included (mapped from the child's own `a:ext`,
  never from a rounded pixel size). A drawing canvas (`wpc:wpc`) places its shapes and
  pictures at their own offset and size inside the canvas (never stretched to the canvas extent),
  over the canvas background (`wpc:bg` fill, `wpc:whole` outline); an inline canvas keeps its own
  height in the flow. A straight line with no width (a vertical connector) is drawn as a level line
  turned a quarter, centred on the line.
- **Drawings in table cells.** A picture anchored in a table cell with `layoutInCell="1"` is laid
  out in the cell: its page- and margin-relative offsets measure from the cell's paragraph and
  column, not from the page. With `layoutInCell="0"` it keeps the page frame.

Tests (`packages/docx-engine/tests/drawing-shapes-fidelity.test.ts`):

- `a hidden anchored shape is not drawn`
- `a hidden inline picture is not drawn but is kept for save`
- `a centred square-wrapped text box floats at the column centre`
- `a thick long-dashed connector keeps its width, dash and own colour`
- `packages/docs-core/tests/textbox-wordart.test.ts`: `a line shape draws its own width and Word dash pattern`
- `a vertical line in a group is drawn as a level line turned a quarter at its place`
- `canvas children sit at their own offsets over the canvas background`
- `an inline canvas draws its picture at the picture own size and offset`
- `a layoutInCell picture measures its margin-relative offset from the cell`
- `children of a group with tiny child units keep their mapped size`
