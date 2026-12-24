// SPDX-License-Identifier: Apache-2.0
/**
 * Pages another source than PDFium extracted (the Design editor's rendered pages) → .docx,
 * through the same page loop and rebuild as a PDF (docs/spec/design-docx-export.md).
 */
import type { ExtractedPage, PdfiumModule } from '../extract'
import { encodeRgbaPng } from '../extract/png'
import type { IrPage, PageRender } from '../ir'
import { readIrDocument, type ConvertOptions, type IrDocument, type PageResult } from '../pipeline'
import { rebuildDocx } from '../rebuild'
import { leaveBehindFloatsOutOfMargins } from './margins'

export type { ExtractedImage, ExtractedPage } from '../extract'
export type { PageRender, PdfChar, RawPath, RawSubpath } from '../ir'
export type { Rect } from '../geometry'
export type { IrDocument, PageResult } from '../pipeline'

/** how the page loop treats the pages: ConvertOptions, with the caller's page picture */
export interface PageAnalysisOptions extends Pick<
  ConvertOptions,
  'onProgress' | 'renderScale' | 'cellData' | 'absoluteLayout' | 'graphicsGuard'
> {
  /** the whole page as a bitmap: the picture a degraded page ships as */
  renderPage?: (index: number, scale: number) => PageRender | null
}

/**
 * Analyze extracted pages into the document IR. Mutates the pages (furniture
 * chars are dropped from them). `pages` must be in page order with `index`
 * set to the 0-based page number.
 */
export function analyzeExtractedPages(
  pages: ExtractedPage[],
  opts: PageAnalysisOptions = {},
): IrDocument {
  // the loop asks the module itself for the page count only
  const pdfium = { _FPDF_GetPageCount: () => pages.length } as unknown as PdfiumModule
  return readIrDocument(
    new Uint8Array(),
    { ...opts, pdfium },
    {
      withPdfDocument: (_m, _bytes, read) => read(0),
      extractPage: (_m, _doc, i) => pages[i]!,
      renderPageByIndexPng: (_m, _doc, i, scale) => opts.renderPage?.(i, scale) ?? null,
      renderPageWithoutTextPng: () => null,
      readDocMetadata: () => ({}),
    },
  )
}

/** the outcome of convertExtractedPagesToDocx */
export interface ExtractedConvertResult {
  docx: Uint8Array
  pages: number
  /** human-readable notes about degraded pages (1-based page numbers) */
  warnings: string[]
  /** per-page outcomes, in page order */
  pageResults: PageResult[]
}

export interface PageLookOptions {
  /**
   * each page's colour as a full-page picture behind everything instead of the
   * document's page colour (w:background), default off. A document with a page
   * colour makes Word lay out an extra empty paragraph after the header, which
   * pushes the body below a top margin smaller than that line (Design pages
   * often have one), and Word prints no page colour by default.
   */
  pageColorAsPicture?: boolean
  /**
   * behind-the-text floats measure the horizontal margins (default true); off for designed
   * pages, where a photo bleeding off the edge would pull the text column to the paper's edge
   */
  behindFloatMargins?: boolean
}

/** a page's colour → its background picture (a page with a picture already keeps that) */
function pinPageColor(page: IrPage): void {
  if (page.bgColor === undefined) return
  if (page.bgRender === undefined && page.render === undefined) {
    page.bgRender = solidRender(page.bgColor)
  }
  delete page.bgColor
}

/** a small opaque picture of one RRGGBB colour; the rebuild stretches it over the page */
function solidRender(hex: string): PageRender {
  const side = 8
  const rgba = new Uint8Array(side * side * 4)
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16))
  for (let i = 0; i < rgba.length; i += 4) {
    rgba[i] = r!
    rgba[i + 1] = g!
    rgba[i + 2] = b!
    rgba[i + 3] = 255
  }
  return {
    data: encodeRgbaPng(rgba, side, side),
    mime: 'image/png',
    pixelWidth: side,
    pixelHeight: side,
  }
}

export async function convertExtractedPagesToDocx(
  pages: ExtractedPage[],
  opts: PageAnalysisOptions & PageLookOptions = {},
): Promise<ExtractedConvertResult> {
  const { irPages, warnings, pageResults, furnitureHf } = analyzeExtractedPages(pages, opts)
  if (opts.pageColorAsPicture) for (const page of irPages) pinPageColor(page)
  if (opts.behindFloatMargins === false) leaveBehindFloatsOutOfMargins(irPages)
  const docx = await rebuildDocx(irPages, { furnitureHf })
  return { docx, pages: irPages.length, warnings, pageResults }
}
