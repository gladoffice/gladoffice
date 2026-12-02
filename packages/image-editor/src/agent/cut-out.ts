// SPDX-License-Identifier: Apache-2.0
/**
 * The one-click cut-out the image editor's agent uses (`selectSubject`, `removeBackground`;
 * docs/spec/image-editor.md, AI) and other editors reach through their host (the design
 * editor's `removeBackground` op: docs/spec/agent-editors.md, Comments, generated pictures,
 * paragraphs and table sizes).
 */
import { fitInto, type Pixels } from '../pixels'

/**
 * The agent's Smart Upscale & Enhance (the `upscale` op): the picture through the upscale
 * model, stopped with the run (`signal`: the worker stops its tiles), and refused when the run
 * was stopped while it ran, so its batch rolls back and nothing is committed
 */
export async function agentUpscale(
  picture: Pixels,
  scale: 1 | 2 | 4,
  signal?: AbortSignal,
): Promise<Pixels> {
  const { upscale } = await import('@gladoffice/cutout/upscale')
  const copy = {
    width: picture.width,
    height: picture.height,
    data: new Uint8ClampedArray(picture.data),
  }
  const result = await upscale(copy, scale, signal ? { signal } : {})
  signal?.throwIfAborted()
  return result
}

/** the longest side the cut-out model is given, as Select subject does */
const MODEL_SIDE = 2048

/** the subject of `picture` as a mask of its size, by the cut-out model (at most MODEL_SIDE px) */
export async function subject(picture: Pixels): Promise<Uint8Array> {
  const { width, height } = picture
  const k = Math.min(1, MODEL_SIDE / Math.max(width, height))
  const small =
    k < 1
      ? fitInto(picture, Math.max(1, Math.round(width * k)), Math.max(1, Math.round(height * k)))
      : picture
  const { findSubject } = await import('@gladoffice/cutout/subject')
  const found = await findSubject(small)
  if (small === picture) return Uint8Array.from(found)
  // the mask back at the picture's size
  const grey: Pixels = {
    width: small.width,
    height: small.height,
    data: new Uint8ClampedArray(small.width * small.height * 4),
  }
  for (let q = 0; q < found.length; q++) grey.data[q * 4 + 3] = found[q]!
  const full = fitInto(grey, width, height)
  return Uint8Array.from({ length: width * height }, (_, q) => full.data[q * 4 + 3]!)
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
  const mask = await subject(pixels)
  if (!masksAway(pixels, mask)) return null
  const clear = cutAlpha(pixels, mask)
  return { blob: await encode(pixels), transparent: Math.round((clear / mask.length) * 100) / 100 }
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
