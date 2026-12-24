// SPDX-License-Identifier: Apache-2.0
import type { PdfiumModule } from '@gladoffice/pdf2docx'
import type { Matrix } from './matrix'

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
  /** float* size */
  _FPDFTextObj_GetFontSize(obj: number, size: number): number
  /** float* width: a Unicode code point's advance at a size, as the PDF gives it */
  _FPDFFont_GetGlyphWidth(font: number, glyph: number, fontSize: number, width: number): number
  /** float* left, bottom, right, top */
  _FPDFPageObj_GetBounds(obj: number, l: number, b: number, r: number, t: number): number
  _FPDFPageObj_CountMarks(obj: number): number
  _FPDFPageObj_GetMark(obj: number, index: number): number
  /** 0 when the mark has no such key (a C string) */
  _FPDFPageObjMark_GetParamValueType(mark: number, key: number): number
  /** a Unicode code point's outline at a size (the font maps it to its own glyph) */
  _FPDFFont_GetGlyphPath(font: number, glyph: number, fontSize: number): number
  _FPDFGlyphPath_CountGlyphSegments(path: number): number
  _FPDFGlyphPath_GetGlyphPathSegment(path: number, index: number): number
  _FPDFPageObj_SetMatrix(obj: number, matrix: number): number
  /** moves the object's clip paths by a matrix of six doubles, given one by one */
  _FPDFPageObj_TransformClipPath(obj: number, ...matrix: Matrix): void
  /** 1 when the font does not say which character a glyph is */
  _FPDFText_HasUnicodeMapError(textPage: number, index: number): number
  _FPDF_SaveAsCopy(doc: number, writer: number, flags: number): number
  // the memory file writer of @embedpdf/pdfium
  _PDFiumExt_OpenFileWriter(): number
  _PDFiumExt_GetFileWriterSize(writer: number): number
  _PDFiumExt_GetFileWriterData(writer: number, buffer: number, size: number): number
  _PDFiumExt_CloseFileWriter(writer: number): void
}

/** FPDF_TEXTRENDERMODE_*: 0 fill, 1 stroke, 2 fill + stroke, 3 invisible, 4–7 the same + clip */
export const TEXT_INVISIBLE = 3
export const FILLMODE_ALTERNATE = 1
/** FPDF_REMOVE_SECURITY */
export const SAVE_WITHOUT_SECURITY = 3
