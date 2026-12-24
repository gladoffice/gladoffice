// SPDX-License-Identifier: Apache-2.0
import type { PdfiumModule } from '@gladoffice/pdf2docx'

/**
 * The PDFium calls the vector reader needs beyond pdf2docx's surface (fpdf_edit.h,
 * fpdf_transformpage.h), all in @embedpdf/pdfium 2.15. Declared here so the upstream
 * engine's interface stays as it is.
 */
export interface VectorPdfium extends PdfiumModule {
  _FPDFPageObj_GetLineCap(obj: number): number
  _FPDFPageObj_GetLineJoin(obj: number): number
  _FPDFPageObj_GetDashCount(obj: number): number
  /** float* dashes, size_t count */
  _FPDFPageObj_GetDashArray(obj: number, dashes: number, count: number): number
  /** float* phase */
  _FPDFPageObj_GetDashPhase(obj: number, phase: number): number
  /** UTF-16LE incl. NUL; returns bytes needed */
  _FPDFTextObj_GetText(obj: number, textPage: number, buffer: number, length: number): number
  /** float* size */
  _FPDFTextObj_GetFontSize(obj: number, size: number): number
  /** a Unicode code point's outline at a size (the font maps it to its own glyph) */
  _FPDFFont_GetGlyphPath(font: number, glyph: number, fontSize: number): number
  _FPDFGlyphPath_CountGlyphSegments(path: number): number
  _FPDFGlyphPath_GetGlyphPathSegment(path: number, index: number): number
  _FPDFPageObj_SetMatrix(obj: number, matrix: number): number
}

/** FPDF_TEXTRENDERMODE_*: 0 fill, 1 stroke, 2 fill + stroke, 3 invisible, 4–7 the same + clip */
export const TEXT_INVISIBLE = 3
export const FILLMODE_ALTERNATE = 1
