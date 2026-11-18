// SPDX-License-Identifier: Apache-2.0
// The still pictures an animation is made of (docs/spec/image-editor.md, Animation → Formats
// in and out): the browser decodes and encodes each still; the frame readers compose the
// stills into whole frames with the file's offsets, blend and dispose operations. Loaded
// with the readers and writers only.
import { blank, type Pixels } from '../pixels'

export type StillDecoder = (bytes: Uint8Array, type: 'image/png' | 'image/webp') => Promise<Pixels>

/** a still PNG or WebP decoded by the browser */
export const decodeStill: StillDecoder = async (bytes, type) => {
  const bitmap = await createImageBitmap(new Blob([bytes.slice()], { type }))
  const { width, height } = bitmap
  const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  return { width, height, data: ctx.getImageData(0, 0, width, height).data }
}

/** a frame encoded by the browser as a still PNG or WebP (codec's `encode`, WebpUnsupported where it cannot) */
export async function encodeStill(p: Pixels, type: 'image/png' | 'image/webp', quality?: number): Promise<Uint8Array> {
  const { encode } = await import('../codec')
  return new Uint8Array(await (await encode(p, type, quality)).arrayBuffer())
}

/** one stored frame of an animated file: its still, where it goes and what happens around it */
export interface Part {
  pixels: Pixels
  x: number
  y: number
  /** ms */
  delay: number
  /** drawn over the canvas (true) or replacing its area (false) */
  blend: boolean
  /** after it is shown: kept, its area cleared to transparent, or the canvas put back as it was before it */
  dispose: 'none' | 'background' | 'previous'
}

/** the parts composed into whole frames, as a player shows them */
export function composeFrames(parts: readonly Part[], width: number, height: number): { pixels: Pixels; delay: number }[] {
  const canvas = blank(width, height)
  const out: { pixels: Pixels; delay: number }[] = []
  for (const part of parts) {
    const { pixels: p, x: left, y: top } = part
    const before = part.dispose === 'previous' ? new Uint8ClampedArray(canvas.data) : null
    for (let y = 0; y < p.height; y++) {
      const cy = top + y
      if (cy < 0 || cy >= height) continue
      for (let x = 0; x < p.width; x++) {
        const cx = left + x
        if (cx < 0 || cx >= width) continue
        const s = (y * p.width + x) * 4
        const d = (cy * width + cx) * 4
        const a = p.data[s + 3]! / 255
        if (!part.blend || a === 1) canvas.data.set(p.data.subarray(s, s + 4), d)
        else if (a > 0) {
          // source over destination, straight alpha
          const da = canvas.data[d + 3]! / 255
          const oa = a + da * (1 - a)
          for (let c = 0; c < 3; c++)
            canvas.data[d + c] = Math.round((p.data[s + c]! * a + canvas.data[d + c]! * da * (1 - a)) / oa)
          canvas.data[d + 3] = Math.round(oa * 255)
        }
      }
    }
    out.push({ pixels: { width, height, data: new Uint8ClampedArray(canvas.data) }, delay: part.delay })
    if (part.dispose === 'background')
      for (let y = Math.max(0, top); y < Math.min(height, top + p.height); y++)
        canvas.data.fill(0, (y * width + Math.max(0, left)) * 4, (y * width + Math.min(width, left + p.width)) * 4)
    else if (before) canvas.data.set(before)
  }
  return out
}
