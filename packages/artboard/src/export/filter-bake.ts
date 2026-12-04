// SPDX-License-Identifier: Apache-2.0
/**
 * Picture filters where a format has none (docs/spec/pptx-mapping.md, Export): PowerPoint
 * gets a filtered picture as a PNG with its filters drawn in by the browser's canvas, and a
 * picture's grain drawn over it (docs/spec/editors/design-styles.md, Grain and halftone).
 */
import type { ArtboardDocument, CanvasElement, ImageElement } from '../types'
import { NEUTRAL_FILTERS } from '../types'
import { imageFilterCss } from '../utils/image-filters'
import { cropGeometry } from '../utils/crop'
import { grainBlend, grainSvg, type Grain } from '../textures/grain'

// the pixel-art pre-scale for PowerPoint and Word comes with this module, so it adds no
// chunk of its own to the exports that load it (docs/spec/editors/design-styles.md,
// Pixel-art pictures)
export { docxPixelPicture, pixelCodecInBrowser, withPixelScaled } from './pixel-scale'

/** a grain to draw over a baked picture: its size in the picture's own px per page px */
export interface BakeGrain {
  grain: Grain
  /** the picture's shown width, page px (its own pixels per page px follow from it) */
  shownWidth: number
}

/** A picture's source drawn with a CSS filter (and a grain), as a PNG data URL; null when it cannot be. */
type BakeFilter = (src: string, filter: string, grain?: BakeGrain) => Promise<string | null>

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
  const grains = new Map<string, BakeGrain>()
  const css = (el: ImageElement) => (el.filters ? imageFilterCss(el.filters) : '')
  const grainOf = (el: ImageElement): BakeGrain | undefined =>
    el.grain && { grain: el.grain, shownWidth: cropGeometry(el).imgW }
  const key = (el: ImageElement) => `${css(el)}\n${JSON.stringify(grainOf(el) ?? null)}\n${el.src}`
  const collect = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'group') collect(el.children)
      else if (el.type === 'image' && el.src && (css(el) || el.grain)) {
        baked.set(key(el), null)
        const grain = grainOf(el)
        if (grain) grains.set(key(el), grain)
      }
    }
  }
  for (const page of doc.pages) collect(page.elements)
  if (!baked.size) return doc
  for (const k of baked.keys()) {
    const [filter, , ...src] = k.split('\n')
    baked.set(k, await bake(src.join('\n'), filter!, grains.get(k)).catch(() => null))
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
      if (el.type !== 'image' || !el.src || !(css(el) || el.grain)) return el
      const src = baked.get(key(el))
      if (!src) return el
      changed = true
      const { grain: _grain, ...rest } = el
      return { ...rest, src, filters: { ...NEUTRAL_FILTERS } }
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
export const bakeFilterInBrowser: BakeFilter = async (src, filter, grain) => {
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
  context.filter = filter || 'none'
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  if (grain) await drawGrain(context, grain, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

/** the grain over a baked picture of `w` × `h` px, at the size it shows on the page */
async function drawGrain(
  context: CanvasRenderingContext2D,
  { grain, shownWidth }: BakeGrain,
  w: number,
  h: number,
): Promise<void> {
  const perPx = shownWidth > 0 ? w / shownWidth : 1
  const svg = grainSvg({ ...grain, size: grain.size * perPx }, 'g', { x: 0, y: 0, w, h }, false)
  const layer = new Image()
  layer.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  await layer.decode()
  context.filter = 'none'
  context.globalAlpha = grain.amount
  context.globalCompositeOperation = grainBlend(grain)
  context.drawImage(layer, 0, 0, w, h)
  context.globalAlpha = 1
  context.globalCompositeOperation = 'source-over'
}
