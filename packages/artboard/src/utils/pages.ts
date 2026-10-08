// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { CanvasElement, DocKind, Page } from '../types'

/** a page's height: its own override, else the document's */
export function pageHeight(doc: { height: number }, page: Page | undefined): number {
  return page?.height ?? doc.height
}

/** document kind for a template category */
export function docKindFor(category: string): DocKind {
  if (category === 'presentation') return 'deck'
  if (category === 'website') return 'site'
  if (category === 'mobile-app') return 'app'
  return 'design'
}

function visit(els: CanvasElement[], fn: (el: CanvasElement) => void) {
  for (const el of els) {
    fn(el)
    if (el.type === 'group') visit(el.children, fn)
  }
}

/** point page links at new page ids (after re-iding pages), in place */
export function remapPageLinks(pages: Page[], idMap: Map<string, string>): void {
  for (const p of pages)
    visit(p.elements, (el) => {
      if (el.link && 'page' in el.link) {
        const to = idMap.get(el.link.page)
        if (to) el.link = { page: to }
      }
    })
}

/** every element of a page, including group children */
export function forEachElement(page: Page, fn: (el: CanvasElement) => void): void {
  visit(page.elements, fn)
}
