// SPDX-License-Identifier: Apache-2.0
/** A design's page as a model picture (docs/spec/ai.md, Annotate for AI): drawn as the exports draw it. */
import type { AgentImage } from '@gladoffice/platform'
import type { AnnotationSet } from '@gladoffice/annotate/payload'
import type { ArtboardDocument } from '../types'
import { pageHeight } from '../utils/pages'
import type { AnnotationView } from './payload'

/** The page drawn as the exports draw it, its long side at most the render tool's (1,568 px). */
async function modelCanvas(
  doc: ArtboardDocument,
  pageIndex: number,
  view?: AnnotationView,
): Promise<{ canvas: HTMLCanvasElement; width: number }> {
  const stored = doc.pages[pageIndex]
  if (!stored) throw new Error('The page is gone.')
  const page = view?.page ?? stored
  const width = view?.width ?? doc.width
  const height = view?.height ?? pageHeight(doc, stored)
  const [{ renderRatio }, { ensureDocumentFonts }, raster] = await Promise.all([
    import('@gladoffice/platform/agent-render'),
    import('../fonts/loader'),
    import('../export/rasterize'),
  ])
  await ensureDocumentFonts({ pages: [page] }).catch(() => undefined)
  const canvas = await raster.rasterizePageToCanvas(page, width, height, {
    scale: renderRatio(width, height, 1),
    number: pageIndex + 1,
    fonts: raster.pictureFonts(),
  })
  return { canvas, width }
}

/**
 * A page as a model picture (Website & App's "Generate semantic code"): at most 1,568 px
 * on its long side, PNG or, over the per-image budget, JPEG.
 */
export async function pagePicture(doc: ArtboardDocument, pageIndex: number): Promise<AgentImage> {
  const { canvasImage } = await import('@gladoffice/platform/agent-render')
  return canvasImage((await modelCanvas(doc, pageIndex)).canvas)
}

/**
 * The page of `set` drawn clean and with its marks, as model pictures; at `view`, the
 * preview width the marks were drawn at, when there is one.
 */
export async function annotationImages(
  doc: ArtboardDocument,
  pageIndex: number,
  set: AnnotationSet,
  view?: AnnotationView,
): Promise<{ annotated: AgentImage; clean: AgentImage }> {
  const [{ markedPictures }, { canvas, width }] = await Promise.all([
    import('@gladoffice/annotate/draw'),
    modelCanvas(doc, pageIndex, view),
  ])
  return markedPictures(canvas, set, width)
}
