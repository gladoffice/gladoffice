<!-- SPDX-License-Identifier: Apache-2.0 -->

# Design → Word export

Status: phase 2. A design's Export dialog offers Word (`.docx`), with Pages (current or
all, all by default) and the export's progress per page; it loads the document's fonts
(`ensureDocumentFonts`, then the browser's pending fonts) before the converter, which
loads on the export. The editor control's `exportAs('docx')` does the same for agents, and
`gladoffice convert <file.glad|file.pptx> --to docx` (MCP `convert`) runs the same
`exportDocx` on the CLI's design page in a local Chrome, after the page has loaded the
document's fonts (conversions.md, Headless exports; a design or a deck).
The web app's build has `pdfResolve` among its plugins. Acceptance: `Design exports Word
from the Export dialog after loading its fonts` (`panels.test.ts`).

## Goal

Turn a Design document (`.glad`, a document-kind template such as a report, brief or
invoice) into a Word file whose text is editable paragraphs in the fonts the design uses,
on pages of the design's own size, with panels, rules and pictures where they were.

Going through the PDF export (`exportPdf` → `packages/pdf2docx`) loses too much: the PDF
page is one picture of everything but the text, so every coloured panel and rule becomes
part of one full-page background image the text drifts off when Word reflows it; fonts
arrive as subset names.

## Pipeline

`exportDocx(doc, opts)` in `packages/artboard/src/export/docx.ts`:

1. Each page renders offscreen with the editor's own `PageRenderer` (`withRenderedPage`).
2. The page is read into pdf2docx's extraction format (`ExtractedPage`): characters from
   the laid-out DOM, filled and stroked paths from the document model placed by the DOM,
   and pictures captured from the rendered elements (`export/docx-page.ts` holds the pure
   mapping).
3. `convertExtractedPagesToDocx` (`packages/pdf2docx/src/glad/convert-pages.ts`) runs the same
   stages a PDF goes through after PDFium: header/footer dedup, `analyzePage`, the
   degrade guards, canvas classification, cross-page stitching, then `rebuildDocx`.
   Both paths run the one loop in `src/pipeline.ts`, each with its own reader of the pages,
   so they share one conversion policy.

`withRenderedPage` only waits for fonts already requested, so the caller loads the
document's fonts first (`ensureDocumentFonts`; the harness renders every page once), or
characters are measured in fallback faces. The Export dialog's Word entry does this.

pdf2docx is loaded only when someone exports. In a browser build its Node-only corners
(`node:zlib`, `font-metrics`) resolve to the stand-ins in `apps/pdf/vite.gladoffice.ts`
(`pdfResolve`); a bundle that imports the exporter needs that plugin.

## Units

Page space is PDF points, y up, origin at the bottom left (`packages/pdf2docx/src/ir.ts`).
Design pages are CSS px at 96 dpi: 1 px = 0.75 pt. An 816 × 1056 px page is Letter
(612 × 792 pt), 794 × 1123 px is A4.

## Mapping

| Design                                                                                      | Read as                                                             | Word result (pdf2docx decides)                                    |
| ------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Text (upright, no warp, horizontal)                                                         | one character per grapheme from the DOM                             | paragraphs, lists, tables of text, runs with family, size, colour |
| Rectangle shape, solid fill, upright, no effects                                            | filled path (its outline as a stroke)                               | page picture, cell shading, card text box, panel behind the text  |
| Rule (a line, or a rectangle at most 4 px across) next to text it spans, or between columns | stroked path                                                        | paragraph border or table rule that travels with the text         |
| Rule away from text (page frames, writing lines, spines)                                    | the rendered element captured                                       | floating picture behind the text, where the design put it         |
| Outline-only rectangle (frames, check boxes)                                                | the rendered element captured                                       | floating picture behind the text                                  |
| Page background, solid                                                                      | page-covering filled path                                           | full-page picture of the colour behind the text                   |
| Picture                                                                                     | the rendered element captured (crop, filters, masks)                | inline or floating picture                                        |
| Pixel-art picture (`pixelated`), upright, nothing drawn over it                             | its pre-scaled PNG (whole factor, nearest-neighbour) at its box     | inline or floating picture, sharp                                 |
| Anything else: other shapes, gradients, icons, effects, charts                              | the rendered element captured                                       | floating picture behind the text                                  |
| Table                                                                                       | its cells' characters, plus the table captured with its text hidden | text over a picture of the grid (untested)                        |
| Rotated group, rotated, vertical or warped text                                             | captured with its element                                           | floating picture, not editable (untested)                         |
| Gradient or picture page background                                                         | the page's background captured                                      | full-page picture behind the text (untested)                      |

Rows marked untested have no case in the ten acceptance templates yet.

Text is never captured into a picture unless it cannot be upright Word text, and plain
solid panels are never captured. A captured element is cut to its painted pixels: JPEG
when every pixel is opaque, else PNG. Captures other than placed pictures are marked
synthetic, so pdf2docx floats them behind the text at their place. Elements are matched
to their rendered nodes inside their own group (copied groups repeat element ids).
Pixel-art pictures are pre-scaled before the pages render (editors/design-styles.md,
Pixel-art pictures); one that is not plain is captured like any picture, its pixels sharp.

## What pdf2docx is told

`exportDocx` passes options that only a source knowing its own layout can give; a PDF
sets none of them, so PDF conversion is unchanged:

- `graphicsGuard: false`: the graphics-loss guard degrades a page to a bitmap when its
  painted area is mostly lost. Here every path is mapped and everything else is already
  a picture, so the guard would only misfire on pages coloured edge to edge.
- `pageColorAsPicture: true`: a page's colour becomes a full-page picture behind the
  text, never the document's page colour (`w:background`). A document with a page colour
  makes Word lay out an extra empty paragraph after the header; under the small top
  margins of Design pages it pushes the whole body down (GladOffice Docs does the same,
  so a two-page brief came out as four). Word also prints no page colour by default.
- `behindFloatMargins: false`: pictures pinned behind the text leave the horizontal page
  margins to the text, or a photo bleeding off the page would pull the text column to the
  paper's edge.
- `PdfChar.sourceParagraph`: each text element, and each paragraph block in it (its own
  alignment, spacing or list row), is a source paragraph; lines of two source paragraphs
  never join one paragraph. A line break alone does not start one, so a title broken over
  two lines keeps its measured line pitch.
- `renderPage`: the page's whole picture, in case the low-confidence or lost-content
  guard ships the page as a bitmap.

The engine reads optional debug switches from `process.env`; the export defines an empty
`process` for the conversion only when the page has none (as the PDF editor's worker
does).

## Characters

For each text node of an upright text element, each grapheme's box comes from
`Range.getBoundingClientRect()`. The browser's text box is the font's ascent plus descent,
which is what pdf2docx's loose box is; the baseline sits at `ascent / (ascent + descent)`
of it (canvas `measureText` font metrics); the ink box comes from `measureText`'s actual
bounding box. The loose box leaves out the letter spacing, so pdf2docx restores it as
character spacing. Family is the first family of the computed `font-family` (the
design's family, e.g. "Source Sans 3"); weight, italic, size (× 0.75 pt), colour,
underline, strike-through, highlight and link come from the computed style and the run.
Letters are in the case `text-transform` shows (`the Word export writes text in the case the
page shows, a word across two styles as one`, `docx-case.test.ts`).
Explicit line breaks are newline characters; soft wraps are not.

## Fonts

The docx names the design's family (`w:rFonts`), never a subset or style name. Word has
bold only, so weights of 600 and up are bold and lighter or heavier weights draw as the
family's regular or bold. GladOffice Docs loads its hosted fonts by family name, so the
family name alone is what makes the file render in the design's fonts.

## Known limits

- Weights other than regular and bold (Thin, Light, SemiBold, Black) become regular or
  bold.
- Element opacity on text is ignored; on rules and solid shapes it blends the colour with
  the page colour.
- pdf2docx reflows the page as a document. Text elements side by side on one baseline
  (a label and its value, a three-column row of headings) merge into one line; a narrow
  text box's paragraph wraps at the page's text column, not at the box; columns with
  boxes in different quadrants can come out in a different order.
- Pictures and captured rules stay where the design put them while the text reflows, so
  check boxes and frame edges can drift from the text they belong to.
- Text over a picture that bleeds off the page, and pages filled to the bottom, can
  overflow onto an extra page in Word or LibreOffice.
- GladOffice Docs shows the first paragraphs of a page lower than LibreOffice does when
  the page starts with pinned pictures, and places card text boxes differently; that is
  a Docs rendering matter, not part of this export.
- Comparisons in LibreOffice on a machine without the design's fonts show substitute
  fonts and more pages.

## Test harness

Scripts live outside the repository (a scratch folder). An untracked dev config merges
`packages/artboard/dev/vite.config.ts` with `pdfResolve()` and lets Vite read the whole
repository; the scripts then drive the artboard render page
(`packages/artboard/dev/render.html`, `window.__renderPage`) with Playwright:

1. Render every page of a template first (that loads every family and weight it uses),
   screenshot it, then call `exportDocx` (or `readDocxPages` to dump the extracted pages
   as JSON and run `analyzeExtractedPages` on them in Node).
2. Convert each `.docx` to PDF with LibreOffice (`soffice --headless --convert-to pdf`)
   and to PNG with `pdftoppm`.
3. Open each `.docx` in the web app's dev server by dropping it on the page, and
   screenshot the Docs pages.
4. Put the original, LibreOffice and Docs columns side by side.

The acceptance set is ten document templates (`packages/templates/templates/doc-*.json`):
pages match the design's size, text is editable in the design's families, panels and
pictures sit where they were.
