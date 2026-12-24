<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/pdf-vector

A PDF page's vector art, or an Illustrator `.ai`'s (an `.ai` saved with "Create PDF
Compatible File" carries a whole PDF), as SVG that the SVG Vector editor imports as
editable shapes: paths with their fills, strokes, dashes, caps, joins and even-odd rule,
text (as text where the caller has the font, else outlines), embedded pictures, clipping
paths, opacity, blend modes, hidden layers, and axial and radial shadings as gradients. Read with PDFium (the
caller's initialised `@embedpdf/pdfium` module) and pdf2docx's document loader; patterns,
shadings and blend modes, which PDFium does not report, from the content streams with
pdf-lib (`src/content.ts`). The SVG Vector editor's File › Import, `gladoffice convert
x.ai --to svg` and the MCP `convert` tool all call it. Spec: docs/spec/svg-editor.md
(Import of .ai and PDF).

## API

- `await vectorFileToSvg(pdfium, bytes, { pages?, keepsFont?, password?, budget? })`: an
  `.ai` or PDF as SVG pages, each with its `warnings` codes (`WARNING_TEXT` words them);
  rejects with `VectorImportError` (`ai-without-pdf`, `postscript`, `not-pdf`) or pdf2docx's
  `PdfLoadError`. `budget` (`DEFAULT_BUDGET`: 100,000 objects, 64 picture megapixels,
  5 million path segments, stops, dashes and characters) is per call, across its pages; a file
  over `paintMegabytes` (100) skips the pdf-lib pass and is drawn by PDFium alone, with the
  `large` warning, as is a page past `paintCharacters` (64 million) of decoded content.
- `pdfToSvg`: the same without the `.ai` checks.

## Rules

- Every painting operator is drawn right or leaves a warning, never dropped silently. The
  clips, blend mode, opacity and visibility of an object are applied in `place`
  (`src/convert.ts`) and nowhere else.
- Text stays text only when our layout puts every glyph where the PDF has it; else it is
  outlined by code, through a copy of the pages whose fonts label their codes (`src/codes.ts`),
  as PDFium gives glyphs by character only.
- Core package: no browser globals, no UI (`bun run check:core-env`).
- Never edits pdf2docx; the PDFium calls pdf2docx does not declare are in `src/pdfium.ts`.

## Test

`bun run --filter @gladoffice/pdf-vector test`: small PDFs written with pdf-lib in the tests.
