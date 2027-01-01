// SPDX-License-Identifier: Apache-2.0
// The masks the panel paints (docs/spec/living-photo.md, 2 and 4.2): one RGBA image, R
// water, G sky, B freeze, A the near/far hint (255 none, 254 near, 253 far: near enough to
// opaque that premultiplying costs nothing), long side ≤ MASK_SIDE,
// in uncropped photo coordinates. Painting and filling are pure on the typed array; only
// pack and unpack need a canvas (browser only).
import { blobToDataUrl, fromBase64 } from '@gladoffice/platform/base64'
import { MASK_SIDE } from './types'

/** the masks image: RGBA bytes, w × h */
export interface Masks {
  w: number
  h: number
  data: Uint8ClampedArray
}

export type MaskChannel = 'water' | 'sky' | 'freeze'
/** the depth layer's brush: a hint of its own beside the masks, near or far or neither */
export type DepthHint = 'near' | 'far'

const OFFSET: Record<MaskChannel, number> = { water: 0, sky: 1, freeze: 2 }
const HINT: Record<DepthHint, number> = { near: 254, far: 253 }
const isHint = (channel: string): channel is DepthHint => Object.hasOwn(HINT, channel)
/** any other alpha says nothing */
const hintOf = (alpha: number) => (alpha === HINT.near || alpha === HINT.far ? alpha : 255)

/** the masks' size for a photo: its own aspect, long side at most MASK_SIDE */
export function maskSize(photoW: number, photoH: number): { w: number; h: number } {
  const s = Math.min(1, MASK_SIDE / Math.max(photoW, photoH))
  return { w: Math.max(1, Math.round(photoW * s)), h: Math.max(1, Math.round(photoH * s)) }
}

export function emptyMasks(photoW: number, photoH: number): Masks {
  const { w, h } = maskSize(photoW, photoH)
  const data = new Uint8ClampedArray(w * h * 4)
  for (let i = 3; i < data.length; i += 4) data[i] = 255
  return { w, h, data }
}

/** one channel as its own plane, 0–255 */
export function channelOf(masks: Masks, channel: MaskChannel): Uint8ClampedArray {
  const out = new Uint8ClampedArray(masks.w * masks.h)
  const o = OFFSET[channel]
  for (let p = 0; p < out.length; p++) out[p] = masks.data[p * 4 + o]!
  return out
}

/**
 * One brush segment from `from` (the previous pointer position; absent: a dab) to (x, y),
 * in mask px: every pixel within `radius` of the segment, full strength inside
 * radius × (1 − softness) and fading to 0 at the radius. A channel takes the larger of
 * its value and the brush; near and far set the hint where the brush is at least half strong;
 * 'erase' lowers all three channels and clears the hint. The stored channels are
 * independent: where freeze is set it wins when drawn, whatever water and sky hold.
 * Returns the changed box [x0, y0, x1, y1) or null.
 */
export function paint(
  masks: Masks,
  channel: MaskChannel | DepthHint | 'erase',
  x: number,
  y: number,
  radius: number,
  softness: number,
  from?: [number, number],
): [number, number, number, number] | null {
  const { w, h, data } = masks
  const [fx, fy] = from ?? [x, y]
  const x0 = Math.max(0, Math.floor(Math.min(x, fx) - radius))
  const y0 = Math.max(0, Math.floor(Math.min(y, fy) - radius))
  const x1 = Math.min(w, Math.ceil(Math.max(x, fx) + radius) + 1)
  const y1 = Math.min(h, Math.ceil(Math.max(y, fy) + radius) + 1)
  if (x0 >= x1 || y0 >= y1 || radius <= 0) return null
  const dx = x - fx
  const dy = y - fy
  const len2 = dx * dx + dy * dy
  const hard = radius * (1 - Math.min(1, Math.max(0, softness)))
  const hint = isHint(channel) ? HINT[channel] : 0
  const o = channel === 'erase' || isHint(channel) ? -1 : OFFSET[channel]
  for (let py = y0; py < y1; py++)
    for (let px = x0; px < x1; px++) {
      // distance from the pixel centre to the segment
      const cx = px + 0.5 - fx
      const cy = py + 0.5 - fy
      const t = len2 ? Math.min(1, Math.max(0, (cx * dx + cy * dy) / len2)) : 0
      const d = Math.hypot(cx - t * dx, cy - t * dy)
      if (d >= radius) continue
      let a = 1
      if (d > hard) {
        const s = 1 - (d - hard) / (radius - hard)
        a = s * s * (3 - 2 * s)
      }
      const v = Math.round(a * 255)
      const i = (py * w + px) * 4
      if (o >= 0) data[i + o] = Math.max(data[i + o]!, v)
      else {
        if (v >= 128) data[i + 3] = hint || 255
        if (!hint) for (let k = 0; k < 3; k++) data[i + k] = Math.min(data[i + k]!, 255 - v)
      }
    }
  return [x0, y0, x1, y1]
}

/**
 * Put a region (0–255 a pixel at the masks' size, from `fillRegion`) into a channel: it
 * replaces the channel, or with `add` (shift-click) joins what is there.
 */
export function fill(
  masks: Masks,
  channel: MaskChannel | DepthHint,
  region: ArrayLike<number>,
  add: boolean,
) {
  const { data } = masks
  if (isHint(channel)) {
    const hint = HINT[channel]
    for (let p = 0, i = 3; p < masks.w * masks.h; p++, i += 4)
      if (region[p]! >= 128) data[i] = hint
      else if (!add && data[i] === hint) data[i] = 255
    return
  }
  const o = OFFSET[channel]
  for (let p = 0; p < masks.w * masks.h; p++) {
    const i = p * 4 + o
    data[i] = add ? Math.max(data[i]!, region[p]!) : region[p]!
  }
}

function canvas(w: number, h: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h)
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

/** the masks from their PNG data URL (browser only) */
export async function unpackMasks(dataUrl: string): Promise<Masks> {
  const blob = new Blob([fromBase64(dataUrl.slice(dataUrl.indexOf(',') + 1))], {
    type: 'image/png',
  })
  const bitmap = await createImageBitmap(blob, {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  })
  const { width: w, height: h } = bitmap
  const c = canvas(w, h)
  const ctx = c.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  const data = ctx.getImageData(0, 0, w, h).data
  for (let i = 3; i < data.length; i += 4) data[i] = hintOf(data[i]!)
  return { w, h, data }
}

/** the masks as a PNG data URL (browser only) */
export async function packMasks(masks: Masks): Promise<string> {
  const { w, h } = masks
  const data = new Uint8ClampedArray(masks.data)
  const c = canvas(w, h)
  const ctx = c.getContext('2d') as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D
  ctx.putImageData(new ImageData(data, w, h), 0, 0)
  const blob =
    'convertToBlob' in c
      ? await c.convertToBlob({ type: 'image/png' })
      : await new Promise<Blob>((resolve, reject) =>
          c.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png'),
        )
  return blobToDataUrl(blob)
}
