// SPDX-License-Identifier: Apache-2.0
/**
 * Pixel-art pictures for Office (docs/spec/editors/design-styles.md, Pixel-art pictures):
 * PowerPoint and Word smooth every picture, so a `pixelated` one goes pre-scaled by a whole
 * factor with nearest-neighbour pixels, every k × k block one source pixel. Loaded with the
 * PowerPoint and Word exports only.
 */
import { dataUrlBytes } from '@gladoffice/platform/base64'
import type { ArtboardDocument, CanvasElement, ImageElement } from '../types'
import { NEUTRAL_FILTERS } from '../types'
import { cropGeometry } from '../utils/crop'

/** output px per page px the factor aims at (an SVG picture's PNG fallback is drawn at 2×) */
const PER_PX = 2
/** the longest side a pre-scaled picture may have */
const MAX_SIDE = 2048

/** RGBA pixels */
export interface Pixels {
  width: number
  height: number
  data: Uint8Array | Uint8ClampedArray
}

/** reads a picture's first frame (null: it cannot) and writes pixels as a PNG data URL */
export interface PixelCodec {
  decode(src: string): Promise<Pixels | null>
  encode(pixels: Pixels): string | Promise<string>
}

/**
 * The whole factor a picture of `natural` px is written at when drawn at `drawn` page px: the
 * smallest that covers the drawn size at 2 px per page px in both directions, at most what
 * keeps the longer side within 2048 px, at least 1.
 */
export function pixelFactor(
  natural: { width: number; height: number },
  drawn: { width: number; height: number },
): number {
  const want = Math.max(
    (drawn.width * PER_PX) / natural.width,
    (drawn.height * PER_PX) / natural.height,
  )
  const cap = Math.floor(MAX_SIDE / Math.max(natural.width, natural.height))
  // a hair over a whole number from float error is that number
  return Math.max(1, Math.min(Math.ceil(want - 1e-9), cap))
}

/** every pixel repeated into a k × k block */
export function upscaleNearest(p: Pixels, k: number): Pixels {
  const width = p.width * k
  const height = p.height * k
  const data = new Uint8ClampedArray(width * height * 4)
  const words = new Uint32Array(data.buffer)
  const from = new Uint32Array(Uint8ClampedArray.from(p.data).buffer)
  for (let y = 0; y < height; y++) {
    const row = Math.floor(y / k) * p.width
    for (let x = 0; x < width; x++) words[y * width + x] = from[row + Math.floor(x / k)]!
  }
  return { width, height, data }
}

const isSvg = (src: string) => src.startsWith('data:image/svg+xml')

/**
 * The document with each pixelated picture's source pre-scaled for Office; a picture that is
 * large enough already, an SVG one or one the codec cannot read keeps its bytes; with
 * `pageIndexes`, only those pages (the ones exported). The document itself is not changed (the
 * same document when nothing was scaled).
 */
export async function withPixelScaled(
  doc: ArtboardDocument,
  codec: PixelCodec,
  pageIndexes?: number[],
): Promise<ArtboardDocument> {
  const decoded = new Map<string, Promise<Pixels | null>>()
  const scaled = new Map<string, Promise<string | null>>()
  const scale = async (el: ImageElement): Promise<string | null> => {
    let source = decoded.get(el.src)
    if (!source) decoded.set(el.src, (source = codec.decode(el.src).catch(() => null)))
    const pixels = await source
    if (!pixels?.width || !pixels.height) return null
    const { imgW, imgH } = cropGeometry(el)
    const k = pixelFactor(pixels, { width: imgW, height: imgH })
    if (k === 1) return null
    const key = `${k}\n${el.src}`
    let out = scaled.get(key)
    if (!out) scaled.set(key, (out = Promise.resolve(codec.encode(upscaleNearest(pixels, k)))))
    return out
  }
  const swap = async (els: CanvasElement[]): Promise<CanvasElement[]> => {
    let changed = false
    const out: CanvasElement[] = []
    for (const el of els) {
      let next = el
      if (el.type === 'group') {
        const children = await swap(el.children)
        if (children !== el.children) next = { ...el, children }
      } else if (el.type === 'image' && el.pixelated && el.src && !isSvg(el.src)) {
        const src = await scale(el)
        if (src) next = { ...el, src }
      }
      changed ||= next !== el
      out.push(next)
    }
    return changed ? out : els
  }
  let changed = false
  const pages: ArtboardDocument['pages'] = []
  for (const [index, page] of doc.pages.entries()) {
    if (pageIndexes && !pageIndexes.includes(index)) {
      pages.push(page)
      continue
    }
    const elements = await swap(page.elements)
    changed ||= elements !== page.elements
    pages.push(elements === page.elements ? page : { ...page, elements })
  }
  return changed ? { ...doc, pages } : doc
}

/** `PixelCodec` in the browser: the first frame drawn on a canvas, a PNG from a canvas */
export const pixelCodecInBrowser: PixelCodec = {
  async decode(src) {
    const image = new Image()
    image.crossOrigin = 'anonymous'
    image.src = src
    await image.decode()
    const { naturalWidth: width, naturalHeight: height } = image
    if (!width || !height) return null
    const context = canvasOf(width, height).getContext('2d', { willReadFrequently: true })
    if (!context) return null
    context.drawImage(image, 0, 0)
    return { width, height, data: context.getImageData(0, 0, width, height).data }
  },
  encode({ width, height, data }) {
    const canvas = canvasOf(width, height)
    const pixels = new ImageData(Uint8ClampedArray.from(data), width, height)
    canvas.getContext('2d')!.putImageData(pixels, 0, 0)
    return canvas.toDataURL('image/png')
  },
}

function canvasOf(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas
}

/** nothing drawn over a picture or around it: Word can take its own bytes at its box */
function plain(el: ImageElement): boolean {
  const { imgW, imgH, left, top } = cropGeometry(el)
  const exact = (a: number, b: number) => Math.abs(a - b) < 0.5
  return (
    el.rotation % 360 === 0 &&
    (el.opacity ?? 1) === 1 &&
    !el.flipH &&
    !el.flipV &&
    !el.mask &&
    el.radius === 0 &&
    !(el.borderWidth && el.borderColor) &&
    !el.shadow &&
    !el.glow &&
    !el.softEdge &&
    !el.reflection &&
    !el.recolor &&
    !el.grain &&
    !el.blend &&
    !el.clipShape &&
    !el.living &&
    !el.stretch &&
    Object.entries(el.filters ?? {}).every(
      ([key, value]) => value === NEUTRAL_FILTERS[key as keyof typeof NEUTRAL_FILTERS],
    ) &&
    exact(left, 0) &&
    exact(top, 0) &&
    exact(imgW, el.width) &&
    exact(imgH, el.height)
  )
}

/**
 * A pre-scaled pixel-art picture as Word takes it, its PNG bytes and size; null for a picture
 * that is not pixelated, not a PNG or has anything drawn over it (it is captured as rendered).
 */
export function docxPixelPicture(
  el: ImageElement,
): { data: Uint8Array; width: number; height: number } | null {
  if (!el.pixelated || !el.src.startsWith('data:image/png;base64,') || !plain(el)) return null
  const data = dataUrlBytes(el.src)
  if (data.length < 24) return null
  const view = new DataView(data.buffer, data.byteOffset)
  // the IHDR's width and height
  return { data, width: view.getUint32(16), height: view.getUint32(20) }
}
