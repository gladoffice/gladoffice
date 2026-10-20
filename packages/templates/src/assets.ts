// SPDX-License-Identifier: MIT
// From artboard (MIT, same author as GladOffice); see NOTICE.
import type { CanvasElement, Page } from '@gladoffice/artboard'

function visit(els: CanvasElement[], fn: (el: CanvasElement & { type: 'image' }) => void) {
  for (const el of els) {
    if (el.type === 'image') fn(el)
    else if (el.type === 'group') visit(el.children, fn)
  }
}

/**
 * Copy of `t` with `asset:<file>` image sources resolved to loadable URLs; each image
 * keeps its picture's name in `picture` and `pictureOrigin` (docs/spec/editors.md,
 * Pictures for a style)
 */
export function resolveAssetRefs<T extends { pages: Page[] }>(
  t: T,
  urlFor: (name: string) => string | undefined,
): T {
  const copy = JSON.parse(JSON.stringify(t)) as T
  for (const p of copy.pages)
    visit(p.elements, (el) => {
      if (!el.src.startsWith('asset:')) return
      const name = el.src.slice('asset:'.length)
      el.src = urlFor(name) ?? ''
      if (el.src) {
        el.picture = name
        el.pictureOrigin = name
      }
    })
  return copy
}
