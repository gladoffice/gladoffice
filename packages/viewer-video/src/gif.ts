// SPDX-License-Identifier: Apache-2.0
// gifenc has no types of its own
// eslint-disable-next-line @typescript-eslint/triple-slash-reference
/// <reference path="./gifenc.d.ts" />
/**
 * Save As GIF (docs/spec/viewers.md, Video), DOM-free: the frames of the part every 1/fps s,
 * at most the width asked and never scaled up, each quantised to its own palette with gifenc
 * (MIT), identical frames merged into one longer frame, looping forever. The viewer's dialog,
 * the CLI and the 3D export share it. Loaded on its Save As.
 */
import { GIFEncoder, applyPalette, quantize } from 'gifenc'
import type { Cut } from './cut'
import { GIF_MAX_FPS, GIF_START } from './gif-settings'

const MAX_DELAY_CS = 0xffff

/** the moments the frames are taken at: from the start, `fps` (at most 24) a second */
export function gifTimes(range: Cut, fps: number): number[] {
  const rate = Math.min(GIF_MAX_FPS, fps)
  const count = Math.max(1, Math.ceil((range.end - range.start) * rate - 1e-9))
  return Array.from({ length: count }, (_, i) => range.start + i / rate)
}

/**
 * The GIF of `range`: `grab(t)` gives the RGBA pixels at `t`, at `size`, taken `fps` times a
 * second. `onProgress` gets the frames done and their count.
 */
export async function writeGif(
  range: Cut,
  size: { width: number; height: number },
  grab: (t: number) => Promise<Uint8ClampedArray>,
  {
    fps = GIF_START.fps,
    onProgress,
  }: { fps?: number; onProgress?: ((done: number, total: number) => void) | undefined } = {},
): Promise<Uint8Array> {
  const { width, height } = size
  const gif = GIFEncoder()
  const times = gifTimes(range, fps)
  const rate = Math.min(GIF_MAX_FPS, fps)
  // GIF delays are whole centiseconds: each frame starts at its own rounded moment, so the
  // rounding never adds up over the part
  const cs = (n: number) => Math.round((n * 100) / rate)
  // the last frame lasts to the end of the range
  const endCs = Math.round((range.end - range.start) * 100)
  let held: { rgba: Uint8ClampedArray; from: number } | null = null
  const flush = (toCs: number) => {
    if (!held) return
    const palette = quantize(held.rgba, 256, { format: 'rgb565' })
    const index = applyPalette(held.rgba, palette, 'rgb565')
    // a GIF delay holds at most 65,535 cs: a longer still is the same frame again
    for (let left = Math.max(1, toCs - cs(held.from)); left > 0; left -= MAX_DELAY_CS) {
      const delay = Math.min(left, MAX_DELAY_CS) * 10
      gif.writeFrame(index, width, height, { palette, delay, repeat: 0 })
    }
  }
  for (let n = 0; n < times.length; n++) {
    const rgba = await grab(times[n]!)
    if (!held || !same(held.rgba, rgba)) {
      flush(cs(n))
      held = { rgba: rgba.slice(), from: n }
    }
    onProgress?.(n + 1, times.length)
  }
  flush(endCs)
  gif.finish()
  return gif.bytes()
}

function same(a: Uint8ClampedArray, b: Uint8ClampedArray): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false
  return true
}
