// SPDX-License-Identifier: Apache-2.0
// gifenc has no types of its own
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./gifenc.d.ts" />
/**
 * Save As GIF (docs/spec/viewers.md, Video): the frames of the part, taken by seeking, at
 * most 15 a second and 480 px wide, each quantised to its own palette with gifenc (MIT),
 * identical frames merged into one longer frame, looping forever. Loaded on its Save As.
 */
import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import type { Cut } from './cut'

export const GIF_MAX_FPS = 15
export const GIF_MAX_WIDTH = 480

/** the GIF's size for a video of `width` × `height` */
export function gifSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, GIF_MAX_WIDTH / Math.max(1, width))
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

/** the moments the frames are taken at: from the start, `fps` (at most 15) a second */
export function gifTimes(range: Cut, fps: number): number[] {
  const rate = Math.min(GIF_MAX_FPS, fps)
  const count = Math.max(1, Math.ceil((range.end - range.start) * rate - 1e-9))
  return Array.from({ length: count }, (_, i) => range.start + i / rate)
}

/** centiseconds from the start to frame `n` (GIF delays are whole centiseconds) */
const cs = (n: number) => Math.round((n * 100) / GIF_MAX_FPS)

/**
 * The GIF of `range`: `grab(t)` gives the RGBA pixels at `t`, at `size`.
 * `onProgress` gets the frames done and their count.
 */
export async function writeGif(
  range: Cut,
  size: { width: number; height: number },
  grab: (t: number) => Promise<Uint8ClampedArray>,
  onProgress?: (done: number, total: number) => void,
): Promise<Uint8Array> {
  const { width, height } = size
  const gif = GIFEncoder()
  const times = gifTimes(range, GIF_MAX_FPS)
  // the last frame lasts to the end of the range
  const endCs = Math.round((range.end - range.start) * 100)
  let held: { rgba: Uint8ClampedArray; from: number } | null = null
  const flush = (toCs: number) => {
    if (!held) return
    const palette = quantize(held.rgba, 256, { format: 'rgb565' })
    const index = applyPalette(held.rgba, palette, 'rgb565')
    const delay = Math.max(1, toCs - cs(held.from)) * 10
    gif.writeFrame(index, width, height, { palette, delay, repeat: 0 })
  }
  for (let n = 0; n < times.length; n++) {
    const rgba = await grab(times[n]!)
    if (!held || !same(held.rgba, rgba)) {
      flush(cs(n))
      held = { rgba: rgba.slice(), from: n }
    }
    onProgress?.(n + 1, times.length)
  }
  flush(Math.max(endCs, cs(held ? held.from + 1 : 1)))
  gif.finish()
  return gif.bytes()
}

function same(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}
