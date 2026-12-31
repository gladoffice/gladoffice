// SPDX-License-Identifier: Apache-2.0
/**
 * The PDF editor's ops without the editor, for the command line and the MCP server
 * (docs/spec/pdf-agent.md, Command line and MCP): `@gladoffice/pdf/headless`. Configure the
 * engine's PDFium with `configurePdfium` (`@gladoffice/pdf/pdfium`) before the first call.
 */
export { cleanPdf } from '../engine/pdfdoc/clean-copy';
export { applyPdfOps, type PdfApplyEnv, type PdfApplyResult, type PdfOutputFile } from './apply';
export { runPdfSteps } from './recipe';
export { pdfHeadlessOps, pdfOpCatalogBody } from './catalog';
export { readPdfFields, readPdfFileInfo, readPdfFileTexts, type PdfFieldEntry } from './read';
export {
  PDF_READ_SECTIONS,
  PDF_UNGUARDED_SECTIONS,
  pdfCopyAllowed,
  readPdfSections,
  type PdfReadSection,
} from './read-sections';
export { configureFallbackFonts } from '../engine/fonts/fallback';
export {
  encodeRgbaAsPng,
  imagesToPdf,
  jpegSize,
  openPdfForExport,
  pdfConversionLosses,
  pdfDocumentText,
  pdfHasScannedPages,
  pdfPagePixels,
  withShownFields,
  type ImageInput,
  type PagePixels,
} from './convert';
