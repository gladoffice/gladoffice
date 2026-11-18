<!-- SPDX-License-Identifier: Apache-2.0 -->

# @gladoffice/pdf2docx

Local PDF → Word, PowerPoint and Excel conversion: extract characters, images and paths
with PDFium, analyse the layout (lines, paragraphs, columns, tables, floats), rebuild an
Office file. Bytes in, bytes out; the caller initialises `@embedpdf/pdfium` and passes the
module in. Used by the PDF editor, Design's Word export and the CLI; editing PDFs is `apps/pdf`.

## API

Exports `.`, `./convert-pages`, `./script`, `./ocr-vision`:

- `convertPdfToDocx`, `convertPdfToPptx`, `convertPdfToXlsx`: the three conversions.
- `convertExtractedPagesToDocx`, `analyzeExtractedPages` (`./convert-pages`): run the same
  pipeline on pages a caller already extracted (Design → Word).
- `extractIrDocument`, `PdfLoadError`, the IR types (`src/ir.ts`), `OcrEngine`.
- `createVisionOcrEngine`, `createWindowsOcrEngine` (`./ocr-vision`, Node only): the system
  OCR helpers as an `OcrEngine` (the CLI's PDF conversions). Added by GladOffice to the
  upstream exports (parity audit, 2026-11-18), so the CLI imports it through the package.

## Layout

- `src/extract/` (PDFium), `src/analyze/` (layout), `src/rebuild*/` (docx, pptx, xlsx writers).
- `ocr-helper/`: native OCR helpers (macOS Vision, Windows OCR) and their build.
- `tests/`: unit and integration tests (`tests/golden/<lang>/`: per-script case notes).

## Test

`bun run --filter @gladoffice/pdf2docx test` and
`bun run --filter @gladoffice/pdf2docx typecheck`; E2E `e2e/web/pdf-office-convert.spec.ts`.

## Rules

- Upstream GenOffice code (Apache-2.0): keep edits minimal so upstream fixes cherry-pick
  cleanly, and put GladOffice additions in other packages. Every edited file says
  `Modified by GladOffice.` after its SPDX line ([AGENTS.md](../../AGENTS.md)). This README is Apache-2.0.
- `src/rebuild/` imports `@gladoffice/font-metrics` (Node); browser builds alias it to a stand-in.

## Spec

[docs/spec/design-docx-export.md](../../docs/spec/design-docx-export.md) and
[docs/spec/parity/pdf.md](../../docs/spec/parity/pdf.md) (Convert).
