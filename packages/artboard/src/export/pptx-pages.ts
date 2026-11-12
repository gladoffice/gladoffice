// SPDX-License-Identifier: Apache-2.0
/**
 * Design → PowerPoint (docs/spec/conversions.md, 7. Slides and Design): a presentation has
 * one slide size, a design's pages may each have their own height. Every slide takes the
 * first page's size; another page's content is fitted to it by the layout-aware resize
 * (uniform scale, elements kept at their edges), as Resize does.
 */
import type { ArtboardDocument } from '../types'
import { pageHeight } from '../utils/pages'
import { resizePageContent } from '../utils/resize'

/** The document with every page at the first page's size; itself when they already are. */
export function slidesOfOneSize(doc: ArtboardDocument): ArtboardDocument {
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
