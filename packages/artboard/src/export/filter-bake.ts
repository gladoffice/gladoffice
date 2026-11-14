// SPDX-License-Identifier: Apache-2.0
/**
 * Picture filters where a format has none (docs/spec/pptx-mapping.md, Export): PowerPoint
 * gets a filtered picture as a PNG with its filters drawn in by the browser's canvas.
 */
import type { ArtboardDocument, CanvasElement, ImageElement } from '../types'
import { NEUTRAL_FILTERS } from '../types'
import { imageFilterCss } from '../utils/image-filters'

/** A picture's source drawn with a CSS filter, as a PNG data URL; null when it cannot be. */
export type BakeFilter = (src: string, filter: string) => Promise<string | null>

/**
 * The document with each filtered picture's source replaced by `bake`'s bitmap and its
 * filters neutral. A picture `bake` cannot draw keeps its source and filters; the document
 * itself is not changed (the same document when nothing was baked).
 */
export async function withBakedFilters(
  doc: ArtboardDocument,
  bake: BakeFilter,
): Promise<ArtboardDocument> {
  const baked = new Map<string, string | null>()
  const key = (el: ImageElement) => `${imageFilterCss(el.filters)}\n${el.src}`
  const collect = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'group') collect(el.children)
      else if (el.type === 'image' && el.src && el.filters && imageFilterCss(el.filters))
        baked.set(key(el), null)
    }
  }
  for (const page of doc.pages) collect(page.elements)
  if (!baked.size) return doc
  for (const k of baked.keys()) {
    const at = k.indexOf('\n')
    baked.set(k, await bake(k.slice(at + 1), k.slice(0, at)).catch(() => null))
  }
  const swap = (els: CanvasElement[]): CanvasElement[] => {
    let changed = false
    const out = els.map((el) => {
      if (el.type === 'group') {
        const children = swap(el.children)
        if (children === el.children) return el
        changed = true
        return { ...el, children }
      }
      if (el.type !== 'image' || !el.src || !el.filters) return el
      const src = baked.get(key(el))
      if (!src) return el
      changed = true
      return { ...el, src, filters: { ...NEUTRAL_FILTERS } }
    })
    return changed ? out : els
  }
  let changed = false
  const pages = doc.pages.map((page) => {
    const elements = swap(page.elements)
    if (elements === page.elements) return page
    changed = true
    return { ...page, elements }
  })
  return changed ? { ...doc, pages } : doc
}

/** The longest side a baked picture keeps (PowerPoint shrinks it anyway). */
const MAX_SIDE = 4096

/** `BakeFilter` in the browser: the picture decoded, drawn with the canvas's own filter. */
export const bakeFilterInBrowser: BakeFilter = async (src, filter) => {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.src = src
  await image.decode()
  const w = image.naturalWidth || image.width
  const h = image.naturalHeight || image.height
  if (!w || !h) return null
  const scale = Math.min(1, MAX_SIDE / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(w * scale))
  canvas.height = Math.max(1, Math.round(h * scale))
  const context = canvas.getContext('2d')
  // a browser without canvas filters keeps the picture as it is
  if (!context || !('filter' in context)) return null
  context.filter = filter
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}
