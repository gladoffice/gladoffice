// SPDX-License-Identifier: Apache-2.0
/**
 * What a picture copied in Docs brings to another document, a table cell, a header or a text
 * box, from the values its HTML carries (docs/spec/docs-native-clipboard.md, Pictures copied on
 * their own). They end up in the saved XML, so nothing but numbers and known words is taken.
 */
import type { ImageWrap } from '@gladoffice/docx-engine'
import { trustedHtml } from '@gladoffice/platform/trusted-types'

type Sides = { l: number; t: number; r: number; b: number }

const number = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null
const oneOf = (value: unknown, ...words: string[]) =>
  words.includes(value as string) ? (value as string) : null

const WRAPS: ImageWrap[] = [
  ...(['square-left', 'square-right', 'tight-left', 'tight-right', 'through-left'] as const),
  ...(['through-right', 'topBottom', 'behind', 'front'] as const),
]

function cropOf(value: unknown): Sides | null {
  const [l, t, r, b] = ['l', 't', 'r', 'b'].map((side) => number((value as Sides)?.[side as 'l']))
  const inside = (a: number | null, z: number | null) =>
    a !== null && z !== null && a > -10 && z > -10 && a + z < 1
  return inside(l!, r!) && inside(t!, b!) ? { l: l!, t: t!, r: r!, b: b! } : null
}

/** a copied picture's alternative text, crop, turn and place */
export function copiedPlaceAndLook(
  el: HTMLElement,
  meta: Record<string, unknown>,
): Record<string, unknown> {
  const { alt = '', decorative } = el.dataset
  return {
    alt: alt || decorative ? { text: alt, ...(decorative ? { decorative: true } : {}) } : null,
    imageAlign: oneOf(meta.imageAlign, 'left', 'center', 'right'),
    imageWrap: oneOf(meta.imageWrap, ...WRAPS),
    imageCrop: cropOf(meta.imageCrop),
    imageRotDeg: number(meta.imageRotDeg),
    imageFlipH: meta.imageFlipH === true,
    imageFlipV: meta.imageFlipV === true,
    imageOffsetXEmu: number(meta.imageOffsetXEmu),
    imageOffsetYEmu: number(meta.imageOffsetYEmu),
    imageRelH: oneOf(meta.imageRelH, 'page', 'margin'),
    imageRelV: oneOf(meta.imageRelV, 'page', 'margin', 'line'),
    imagePosH: oneOf(meta.imagePosH, 'left', 'center', 'right'),
    imagePosV: oneOf(meta.imagePosV, 'top', 'center', 'bottom'),
  }
}

/**
 * Pasted HTML with each block picture copied in Docs as one in the line of text, for a place that
 * holds no block picture. A cropped one comes whole, at the same scale, as a picture from Word;
 * one wider than `room` px is scaled down to it.
 */
export function inlineCopiedPictures(html: string, room = Infinity): string {
  if (!html.includes('data-image-meta')) return html
  const doc = new DOMParser().parseFromString(trustedHtml(html), 'text/html')
  for (const block of doc.querySelectorAll<HTMLElement>('[data-image-meta]')) {
    const picture = block.querySelector('img')
    let meta: Record<string, unknown> = {}
    try {
      meta = JSON.parse(block.dataset.imageMeta!) as Record<string, unknown>
    } catch {
      /* the picture then has its own size */
    }
    const crop = cropOf(meta.imageCrop) ?? { l: 0, t: 0, r: 0, b: 0 }
    const width = (number(meta.imageWidthPx) ?? 0) / (1 - crop.l - crop.r)
    const height = (number(meta.imageHeightPx) ?? 0) / (1 - crop.t - crop.b)
    const scale = Math.min(1, room / width)
    const line = doc.createElement('img')
    line.dataset.inlineImage = '1'
    // an SVG picture's own image is its PNG, which every reader shows
    line.src = String(meta.imagePng ?? picture?.getAttribute('src') ?? '')
    line.alt = block.dataset.alt ?? ''
    if (width > 0 && height > 0) {
      line.width = Math.max(1, Math.round(width * scale))
      line.height = Math.max(1, Math.round(height * scale))
    }
    block.replaceWith(line)
  }
  return doc.body.innerHTML
}
