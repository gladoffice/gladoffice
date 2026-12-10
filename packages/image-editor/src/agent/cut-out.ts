// SPDX-License-Identifier: Apache-2.0
/**
 * The one-click cut-out the image editor's agent uses (`selectSubject`, `removeBackground`;
 * docs/spec/image-editor.md, AI) and other editors reach through their host (the design
 * editor's `removeBackground` op: docs/spec/agent-editors.md, Comments, generated pictures,
 * paragraphs and table sizes).
 */
import { fitInto, type Pixels } from '../pixels'

/**
 * a `width` × `height` mask scaled (bilinear) to `toWidth` × `toHeight`; here, in a chunk that
 * loads on use, rather than in a module of the image editor's first open
 */
export function scaleMask(
  mask: ArrayLike<number>,
  width: number,
  height: number,
  toWidth: number,
  toHeight: number,
): Uint8Array {
  if (width === toWidth && height === toHeight) return Uint8Array.from(mask)
  const out = new Uint8Array(toWidth * toHeight)
  const kx = width / toWidth
  const ky = height / toHeight
  for (let y = 0; y < toHeight; y++) {
    const sy = Math.min(height - 1, Math.max(0, (y + 0.5) * ky - 0.5))
    const y0 = Math.floor(sy)
    const y1 = Math.min(height - 1, y0 + 1)
    const fy = sy - y0
    for (let x = 0; x < toWidth; x++) {
      const sx = Math.min(width - 1, Math.max(0, (x + 0.5) * kx - 0.5))
      const x0 = Math.floor(sx)
      const x1 = Math.min(width - 1, x0 + 1)
      const fx = sx - x0
      const top = mask[y0 * width + x0]! * (1 - fx) + mask[y0 * width + x1]! * fx
      const bottom = mask[y1 * width + x0]! * (1 - fx) + mask[y1 * width + x1]! * fx
      out[y * toWidth + x] = Math.round(top * (1 - fy) + bottom * fy)
    }
  }
  return out
}

/** the longest side the cut-out model is given, as Select subject does */
const MODEL_SIDE = 2048

/** the cut-out model's mask of a picture: the app's worker, or the command line's own run (`@gladoffice/cutout/node`) */
type FindSubject = (picture: Pixels) => Promise<Uint8ClampedArray>

/** the subject of `picture` as a mask of its size, by the cut-out model (at most MODEL_SIDE px) */
export async function subject(picture: Pixels, find?: FindSubject): Promise<Uint8Array> {
  const { width, height } = picture
  const k = Math.min(1, MODEL_SIDE / Math.max(width, height))
  const small =
    k < 1
      ? fitInto(picture, Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k)))
      : picture
  const found = await (find ?? (await import('@gladoffice/cutout/subject')).findSubject)(small)
  return scaleMask(found, small.width, small.height, width, height)
}

/**
 * The picture with its background transparent (the `removeBackground` op's edit on a whole
 * picture: its colours kept, the background's alpha lowered to the mask), as a PNG, and the
 * share of it now fully transparent; null when the model finds no background to remove.
 */
export async function removePictureBackground(
  src: string | Blob,
): Promise<{ blob: Blob; transparent: number } | null> {
  const { decode, encode } = await import('../codec')
  const { pixels } = await decode(src)
  const transparent = await cutOutPixels(pixels)
  return transparent === null ? null : { blob: await encode(pixels), transparent }
}

/**
 * `removePictureBackground` on pixels, in place (the CLI's design `removeBackground`):
 * the share now fully transparent, or null when the model finds no background to remove
 */
export async function cutOutPixels(p: Pixels, find?: FindSubject): Promise<number | null> {
  const mask = await subject(p, find)
  if (!masksAway(p, mask)) return null
  return Math.round((cutAlpha(p, mask) / mask.length) * 100) / 100
}

/** whether `mask` would make any pixel of `p` more transparent */
export function masksAway(p: Pixels, mask: Uint8Array): boolean {
  for (let q = 0; q < mask.length; q++) if (mask[q]! < p.data[q * 4 + 3]!) return true
  return false
}

/** lowers each pixel's alpha to the mask's (in place); returns the count now fully transparent */
export function cutAlpha(p: Pixels, mask: Uint8Array): number {
  let clear = 0
  for (let q = 0; q < mask.length; q++) {
    p.data[q * 4 + 3] = Math.min(p.data[q * 4 + 3]!, mask[q]!)
    if (!p.data[q * 4 + 3]) clear++
  }
  return clear
}
