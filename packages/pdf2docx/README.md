<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/pdf2docx

Local PDF → Word, PowerPoint and Excel conversion: extract characters, images and paths
with PDFium, analyse the layout (lines, paragraphs, columns, tables, floats), rebuild an
Office file. Bytes in, bytes out; the caller initialises `@embedpdf/pdfium` and passes the
module in. Used by the PDF editor, Design's Word export and the CLI; editing PDFs is `apps/pdf`.

## API

Exports `.`, `./convert-pages`, `./render-as-shown`, `./script`:

- `convertPdfToDocx`, `convertPdfToPptx`, `convertPdfToXlsx`: the three conversions.
- `convertExtractedPagesToDocx`, `analyzeExtractedPages` (`./convert-pages`): run the same
  pipeline on pages a caller already extracted (Design → Word).
- `renderPageAsShownPng` (`./render-as-shown`): a page's picture with its annotations and form
  fields, for the CLI.
- `extractIrDocument`, `PdfLoadError`, the IR types (`src/ir.ts`), `OcrEngine`.

## Layout

- `src/extract/` (PDFium), `src/analyze/` (layout), `src/rebuild*/` (docx, pptx, xlsx writers).
- `src/glad/`: what is ours beside upstream's code; `tests/glad/` tests it.
- `ocr-helper/`: native OCR helpers (macOS Vision, Windows OCR) and their build.
- `tests/`: unit and integration tests (`tests/golden/<lang>/`: per-script case notes).

## Test

`bun run --filter @gladoffice/pdf2docx test` and
`bun run --filter @gladoffice/pdf2docx typecheck`; E2E `e2e/web/pdf-office-convert.spec.ts`.

## Rules

- Upstream GenOffice code (Apache-2.0) outside `glad/`: where a change goes and how to update is
  in [UPSTREAM.md](../../UPSTREAM.md). This README is Apache-2.0.
- `src/rebuild/` imports `@gladoffice/font-metrics` (Node); browser builds alias it to a stand-in.

## Spec

[docs/spec/design-docx-export.md](../../docs/spec/design-docx-export.md) and
[docs/spec/parity/pdf.md](../../docs/spec/parity/pdf.md) (Convert).
