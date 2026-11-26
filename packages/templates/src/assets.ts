// SPDX-License-Identifier: MIT
// From the design editor (MIT, same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import type { Page } from '@gladoffice/artboard/model'
import { assetName, forEachPictureSource } from '../scripts/picture-sources.mjs'

/**
 * Copy of `t` with `asset:<file>` picture sources resolved to loadable URLs: images, page
 * backgrounds and picture or texture fills (picture-sources.mjs). Each image keeps its
 * picture's name in `picture` and `pictureOrigin` (docs/spec/editors.md, Library pictures).
 * An image whose picture cannot be resolved becomes an empty frame; a background or fill
 * whose picture cannot be resolved is dropped, leaving the page's or shape's colour.
 */
export function resolveAssetRefs<T extends { pages: Page[] }>(
  t: T,
  urlFor: (name: string) => string | undefined,
): T {
  const copy = JSON.parse(JSON.stringify(t)) as T
  const dropped = new Set<object>()
  forEachPictureSource(copy, ({ field, holder }) => {
    const name = assetName(holder.src)
    if (name === undefined) return
    holder.src = urlFor(name) ?? ''
    if (field !== 'image') {
      if (!holder.src) dropped.add(holder)
      return
    }
    const el = holder as { picture?: string; pictureOrigin?: string }
    if (holder.src) {
      el.picture = name
      el.pictureOrigin = name
    }
  })
  if (dropped.size) dropPictures(copy, dropped)
  return copy
}

/** removes the background and fill pictures in `holders` */
function dropPictures(t: { pages: Page[] }, holders: Set<object>) {
  type Holder = { backgroundImage?: object; fillImage?: object; children?: Holder[] }
  const visit = (els: Holder[] | undefined) => {
    for (const el of els ?? []) {
      if (el.fillImage && holders.has(el.fillImage)) delete el.fillImage
      visit(el.children)
    }
  }
  for (const p of t.pages as unknown as (Holder & { elements: Holder[] })[]) {
    if (p.backgroundImage && holders.has(p.backgroundImage)) delete p.backgroundImage
    visit(p.elements)
  }
}
