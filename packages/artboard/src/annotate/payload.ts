// SPDX-License-Identifier: Apache-2.0
/**
 * A design's page for Annotate for AI (docs/spec/ai.md, Annotate for AI): its visible
 * elements with their boxes in page px, and how the model text names them.
 */
import type { AnnotatedPage, PageWords, PlacedElement } from '@gladoffice/annotate/payload'
import type { ArtboardDocument, CanvasElement, Page } from '../types'
import { aabbOf } from '../utils/geometry'
import { pageHeight } from '../utils/pages'
import { pagePlacements } from '../utils/transform'

/** The page as the canvas drew it at a preview width (`preview.layout`). */
export interface AnnotationView {
  page: Page
  width: number
  height: number
  breakpoint: string
}
export type PageId = { pageId: string; pageIndex: number }

function textOfElement(el: CanvasElement): string | undefined {
  if (el.type === 'text') return el.text
  if (el.type === 'table')
    return el.rows.map((row) => row.cells.map((cell) => cell.text).join(' | ')).join(' / ')
  return undefined
}

/** Every visible element that is not a group, with its box on the page, bottom first. */
function placedElements(page: Page): PlacedElement[] {
  const out: PlacedElement[] = []
  for (const { el, place, group } of pagePlacements(page, (el) => !!el.hidden)) {
    if (el.type === 'group') continue
    const text = textOfElement(el)
    out.push({
      box: aabbOf(place),
      ref: {
        id: el.id,
        type: el.type,
        ...(el.name ? { name: el.name } : {}),
        ...(el.role ? { role: el.role } : {}),
        ...(text ? { text } : {}),
        ...(group ? { group } : {}),
      },
    })
  }
  return out
}

export function annotatedPage(
  doc: ArtboardDocument,
  pageIndex: number,
  view?: AnnotationView,
): AnnotatedPage<PageId> {
  const stored = doc.pages[pageIndex]
  if (!stored) throw new Error('The annotated page is gone.')
  return {
    id: { pageId: stored.id, pageIndex },
    width: view?.width ?? doc.width,
    height: view?.height ?? pageHeight(doc, stored),
    ...(view ? { preview: { width: view.width, breakpoint: view.breakpoint } } : {}),
    elements: placedElements(view?.page ?? stored),
  }
}

export const pageWords = (
  { pageId, pageIndex }: PageId,
  { width, height }: { width: number; height: number },
  preview?: { width: number; breakpoint: string },
): PageWords => ({
  page: `${pageIndex} (0-based; id ${pageId}; ${width}×${height} px)`,
  coordinates: preview
    ? `The page was marked on the ${preview.width} px wide ${preview.breakpoint} preview: coordinates are page px of the page laid out at that width, not the stored design's.`
    : 'Coordinates are page px, as design_read gives them.',
})
