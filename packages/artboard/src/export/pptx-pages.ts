// SPDX-License-Identifier: Apache-2.0
/**
 * Design → PowerPoint (docs/spec/conversions.md, 7. Slides and Design): a presentation has
 * one slide size, a design's pages may each have their own height. Every slide takes the
 * first page's size; another page's content is fitted to it by the layout-aware resize
 * (uniform scale, elements kept at their edges), as Resize does.
 */
import type { ArtboardDocument } from '../types'
import { pageHeight, pxPerInch } from '../utils/pages'
import { resizeDocument, resizePageContent } from '../utils/resize'

/** PowerPoint's px to the inch in the PPTX writer (pptx-artboard: 6350 EMU a px) */
const PPTX_PX_PER_INCH = 144

/**
 * The document as the PPTX writer takes it (docs/spec/editors/design.md, PDF and print page
 * size): every page at the first page's size, and a design, website, app or video, whose px
 * are CSS px, scaled whole by 144/96 so its slide keeps its real inches (A4 stays A4, 9525
 * EMU a px; 16 px type is 12 pt). A deck's px are PowerPoint's already. Itself when nothing
 * changes; the document passed in is never changed.
 */
export function pptxDocument(doc: ArtboardDocument): ArtboardDocument {
  const same = slidesOfOneSize(doc)
  const scale = PPTX_PX_PER_INCH / pxPerInch(doc)
  if (scale === 1) return same
  const copy = same === doc ? structuredClone(doc) : same
  resizeDocument(copy, copy.width * scale, copy.height * scale, true)
  // what lies on the pages beside their elements
  for (const guide of copy.guides ?? []) guide.pos *= scale
  for (const comment of copy.pages.flatMap((page) => page.comments ?? [])) {
    comment.x *= scale
    comment.y *= scale
  }
  return copy
}

/** The document with every page at the first page's size; itself when they already are. */
function slidesOfOneSize(doc: ArtboardDocument): ArtboardDocument {
  const height = pageHeight(doc, doc.pages[0])
  if (height === doc.height && doc.pages.every((page) => page.height === undefined)) return doc
  const copy = structuredClone(doc)
  copy.height = height
  for (const page of copy.pages) {
    const from = { width: doc.width, height: pageHeight(doc, page) }
    delete page.height
    resizePageContent(page, from, { width: doc.width, height })
  }
  return copy
}
