// SPDX-License-Identifier: Apache-2.0
// The engine's PDFium is the shared one (`@gladoffice/platform/pdfium`); this path stays so
// the engine's imports, `@gladoffice/pdf/pdfium` and tests' mocks keep working.
export {
  configurePdfium,
  getPdfium,
  pdfiumSource,
  type Pdfium,
  type PdfiumSource,
} from '@gladoffice/platform/pdfium';
