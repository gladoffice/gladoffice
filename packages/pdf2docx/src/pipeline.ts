// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Shared PDF → IR pipeline (P25): the extract → furniture-dedup → analyze →
 * confidence-downgrade loop that used to live inside convertPdfToDocx, split
 * out so the PPTX exporter consumes the exact same IR without duplicating the
 * conversion policy. Pure and synchronous — rebuild layers stay per-format.
 * Everything after extraction lives in convert-pages.ts, which other page
 * sources (the Design editor's Word export) share.
 */
import { analyzeExtractedPages, type IrDocument } from './convert-pages'
import {
  extractPage,
  PdfLoadError,
  readDocMetadata,
  renderPageByIndexPng,
  renderPageWithoutTextPng,
  withPdfDocument,
} from './extract'
import type { ExtractedPage, PdfiumModule } from './extract'
import { tryOcrScannedPage, type OcrEngine } from './ocr'

export {
  analyzeExtractedPages,
  authoredInkBoxes,
  isScannedDocument,
  stitchCrossPageParagraphs,
} from './convert-pages'
export type { IrDocument, PageAnalysisOptions, PageResult } from './convert-pages'

export interface ConvertOptions {
  /** initialized @embedpdf/pdfium module (see package header comment) */
  pdfium: PdfiumModule
  onProgress?: (page: number, total: number) => void
  /** raster scale for fallback page renders (pixels per point), default 2 */
  renderScale?: number
  /** user password for encrypted PDFs (P22); load failures throw PdfLoadError */
  password?: string
  /**
   * local OCR engine for scanned pages (platform-supplied; see src/ocr.ts).
   * Only pages with NO usable text layer enter the OCR path; every gate
   * failure keeps today's full-page-image fallback.
   */
  ocr?: OcrEngine
  /**
   * cell-data mode (xlsx exporter): the output carries data rows, not a page
   * facsimile, so bitmap fallbacks are pure loss. Keeps text covered by
   * vector-illustration regions (no rasterization) and ships text-bearing
   * pages instead of degrading them for layout-fidelity reasons.
   */
  cellData?: boolean
  /**
   * absolute-layout mode (pptx exporter): every block lands at its measured
   * coordinates, so flow-only signals (overlapping blocks) never lower the
   * page confidence, and a graphics-lost page keeps its text editable over a
   * text-free render of the page instead of collapsing to one bitmap.
   */
  absoluteLayout?: boolean
}

export function extractIrDocument(pdf: Uint8Array, opts: ConvertOptions): IrDocument {
  const m = opts.pdfium
  let out: IrDocument | null = null
  withPdfDocument(
    m,
    pdf,
    (doc) => {
      const total = m._FPDF_GetPageCount(doc)
      // a document that opens but exposes ZERO pages is unreadable in practice
      // (e.g. PDF 2.0 BrotliDecode page trees PDFium cannot decompress) — a
      // structured rejection beats silently writing an empty output file (P27)
      if (total <= 0) throw new PdfLoadError('corrupt', 0)
      const extractedPages: ExtractedPage[] = []
      for (let i = 0; i < total; i++) {
        extractedPages.push(
          extractPage(m, doc, i, {
            renderScale: opts.renderScale,
            rasterizeVectorRegions: !opts.cellData,
            cellData: opts.cellData,
          }),
        )
      }
      const ocr = opts.ocr
      out = analyzeExtractedPages(extractedPages, {
        onProgress: opts.onProgress,
        renderScale: opts.renderScale,
        cellData: opts.cellData,
        absoluteLayout: opts.absoluteLayout,
        renderPage: (i, scale) => renderPageByIndexPng(m, doc, i, scale),
        renderPageWithoutText: (i, scale) => renderPageWithoutTextPng(m, doc, i, scale),
        // Recognition reads a dedicated >=3 px/pt render (~216 dpi) — the
        // scale-2 fallback render costs measurable accuracy on small print.
        recoverScannedPage: ocr
          ? (i, extracted) =>
              tryOcrScannedPage(
                extracted,
                ocr,
                renderPageByIndexPng(m, doc, i, Math.max(opts.renderScale ?? 2, 3)) ?? undefined,
              )
          : undefined,
        meta: readDocMetadata(m, doc),
      })
    },
    opts.password,
  )
  return out!
}
