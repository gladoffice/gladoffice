// SPDX-License-Identifier: Apache-2.0
// A picture reduced to a palette (docs/spec/image-editor.md, Save options): only overflow
// needs gifenc's quantizer (MIT) and nearest-color mapping, with Floyd–Steinberg
// dithering when asked. Used by GIF out and by PNG with a palette, in the format worker.
// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- an ambient module shim, which an import cannot load
/// <reference path="./gifenc.d.ts" />
import { applyPalette, quantize } from 'gifenc'
import type { Pixels } from '../pixels'

interface Reduced {
  /** [r, g, b, a] each */
  palette: number[][]
  /** a palette index a pixel */
  index: Uint8Array
}

/**
 * `p` in at most `colors` colors (2–256). `oneBitAlpha`: a pixel is either opaque or fully
 * transparent (GIF); otherwise the palette keeps partial alpha (PNG's tRNS).
 */
export function reduce(
  p: Pixels,
  colors: number,
  options: { dither?: boolean; oneBitAlpha?: boolean } = {},
): Reduced {
  // gifenc reads the whole buffer as 32-bit pixels: a copy of exactly the picture
  const rgba = new Uint8Array(p.data)
  // a clear pixel (alpha 0, or below half with one-bit alpha) takes an entry of its own and
  // stays out of the quantizer, so it never blends with a visible color; it stands in as
  // the first visible pixel there
  const clear = new Uint8Array(rgba.length / 4)
  let clears = 0
  let partial = false
  let visible = -1
  for (let i = 0; i < clear.length; i++) {
    const a = rgba[i * 4 + 3]!
    if (options.oneBitAlpha ? a <= 127 : a === 0) {
      clear[i] = 1
      clears++
    } else {
      if (visible < 0) visible = i
      if (options.oneBitAlpha) rgba[i * 4 + 3] = 255
      else if (a !== 255) partial = true
    }
  }
  const palette: number[][] = []
  let index: Uint8Array = new Uint8Array(clear.length)
  if (visible >= 0) {
    const stand = rgba.slice(visible * 4, visible * 4 + 4)
    for (let i = 0; i < clear.length; i++) if (clear[i]) rgba.set(stand, i * 4)
    const format = partial ? 'rgba4444' : 'rgb565'
    const wanted = Math.max(clears ? 1 : 2, Math.min(256, colors) - (clears ? 1 : 0))
    const pixels = new Uint32Array(rgba.buffer)
    const exact = new Map<number, number>()
    for (let i = 0; i < pixels.length; i++) {
      const color = pixels[i]!
      let n = exact.get(color)
      if (n === undefined) {
        n = exact.size
        exact.set(color, n)
        if (n === wanted) break
        palette.push([...rgba.subarray(i * 4, i * 4 + 4)])
      }
      index[i] = n
    }
    if (exact.size > wanted) {
      palette.length = 0
      for (const c of quantize(rgba, wanted, { format }))
        palette.push(c.length === 3 ? [c[0]!, c[1]!, c[2]!, 255] : c)
      index = options.dither
        ? dithered(rgba, p.width, palette, clear)
        : applyPalette(rgba, palette, format)
    }
  }
  if (clears) {
    palette.push([0, 0, 0, 0])
    for (let i = 0; i < clear.length; i++) if (clear[i]) index[i] = palette.length - 1
  }
  return { palette, index }
}

/** the nearest palette entry to a color, alpha weighed like the channels */
function nearest(palette: number[][], r: number, g: number, b: number, a: number): number {
  let best = 0
  let bestDistance = Infinity
  for (let i = 0; i < palette.length; i++) {
    const c = palette[i]!
    const d = (c[0]! - r) ** 2 + (c[1]! - g) ** 2 + (c[2]! - b) ** 2 + (c[3]! - a) ** 2
    if (d < bestDistance) {
      bestDistance = d
      best = i
    }
  }
  return best
}

/** Floyd–Steinberg over the color channels; alpha is taken as it is; `clear` pixels are skipped */
function dithered(
  rgba: Uint8Array,
  width: number,
  palette: number[][],
  clear: Uint8Array,
): Uint8Array {
  const count = rgba.length / 4
  const height = count / width
  const index = new Uint8Array(count)
  // the error carried into this row and the next, 3 channels a pixel (one pixel of margin each side)
  let here = new Float32Array((width + 2) * 3)
  let below = new Float32Array((width + 2) * 3)
  // the nearest entry of a color at 5-6-5 bits (and 4-bit alpha), found once
  const cache = new Map<number, number>()
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      if (clear[i]) continue
      const at = i * 4
      const a = rgba[at + 3]!
      const e = (x + 1) * 3
      const r = clamp(rgba[at]! + here[e]!)
      const g = clamp(rgba[at + 1]! + here[e + 1]!)
      const b = clamp(rgba[at + 2]! + here[e + 2]!)
      const key = ((r >> 3) << 15) | ((g >> 2) << 9) | ((b >> 3) << 4) | (a >> 4)
      let n = cache.get(key)
      if (n === undefined) cache.set(key, (n = nearest(palette, r, g, b, a)))
      index[i] = n
      const c = palette[n]!
      const er = r - c[0]!
      const eg = g - c[1]!
      const eb = b - c[2]!
      // 7/16 right, 3/16 below left, 5/16 below, 1/16 below right
      spread(here, e + 3, er, eg, eb, 7 / 16)
      spread(below, e - 3, er, eg, eb, 3 / 16)
      spread(below, e, er, eg, eb, 5 / 16)
      spread(below, e + 3, er, eg, eb, 1 / 16)
    }
    ;[here, below] = [below, here]
    below.fill(0)
  }
  return index
}

const clamp = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : Math.round(v))

function spread(row: Float32Array, at: number, r: number, g: number, b: number, k: number): void {
  row[at] = row[at]! + r * k
  row[at + 1] = row[at + 1]! + g * k
  row[at + 2] = row[at + 2]! + b * k
}
