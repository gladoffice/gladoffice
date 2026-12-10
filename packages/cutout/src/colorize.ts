// SPDX-License-Identifier: Apache-2.0
// Colorize (docs/spec/image-editor.md, Colorize): DDColor tiny sees the picture's lightness at
// 512 × 512 and answers its colour (CIE a*b*) at that size; the picture keeps its own lightness
// at full resolution and takes the colour, upsampled, so no detail is lost and nothing is tiled.
// The model's pre- and post-processing are upstream's (DDColor's inference script, which uses
// OpenCV's float sRGB ↔ L*a*b*, D65).
import type { Pixels } from './colour'

/** the model's one input size, square */
export const COLORIZE_SIZE = 512

/** sRGB byte to linear light */
const LINEAR = new Float32Array(256).map((_, i) => {
  const c = i / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
})
const fInverse = (t: number) => (t > 6 / 29 ? t * t * t : (116 * t - 16) / (24389 / 27))
// D65 white
const XN = 0.95047
const ZN = 1.08883

// A merge reads two tables per pixel instead of a cube root and three powers (a 24 MP layer
// took seconds): L* of linear Y, and sRGB of linear light, each 4,096 steps read with linear
// interpolation, which keeps them within a hundredth of a level of the formulas.
const STEPS = 4096
const table = (fn: (v: number) => number) =>
  new Float32Array(STEPS + 1).map((_, i) => fn(i / STEPS))
const L_OF_Y = table((y) => (y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y))
const SRGB = table((c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055))
const read = (values: Float32Array, v: number) => {
  const at = Math.min(1, Math.max(0, v)) * STEPS
  const i = Math.min(STEPS - 1, at | 0)
  return values[i]! + (values[i + 1]! - values[i]!) * (at - i)
}

/** L* (0–100) of an sRGB pixel, bytes */
export function lightness(r: number, g: number, b: number): number {
  return read(L_OF_Y, 0.2126 * LINEAR[r]! + 0.7152 * LINEAR[g]! + 0.0722 * LINEAR[b]!)
}

/** L*a*b* to linear RGB, unclipped, written into `out` */
function labToLinear(l: number, a: number, b: number, out: Float64Array) {
  const fy = (l + 16) / 116
  const x = XN * fInverse(fy + a / 500)
  const y = fInverse(fy)
  const z = ZN * fInverse(fy - b / 200)
  out[0] = 3.2404542 * x - 1.5371385 * y - 0.4985314 * z
  out[1] = -0.969266 * x + 1.8760108 * y + 0.041556 * z
  out[2] = 0.0556434 * x - 0.2040259 * y + 1.0572252 * z
}

const inGamut = (rgb: Float64Array) =>
  rgb[0]! >= -0.0001 &&
  rgb[0]! <= 1.0001 &&
  rgb[1]! >= -0.0001 &&
  rgb[1]! <= 1.0001 &&
  rgb[2]! >= -0.0001 &&
  rgb[2]! <= 1.0001

/**
 * The model's input: the picture shrunk (each target pixel the mean of the source pixels it
 * covers) to 512 × 512, as grey of its own lightness (L*, a* = b* = 0, back to sRGB), planar
 * RGB 0–1, 1 × 3 × 512 × 512. Transparent pixels count as they are (their colour channels).
 */
export function colorizeInput({ width, height, data }: Pixels): Float32Array {
  const n = COLORIZE_SIZE
  const plane = n * n
  const out = new Float32Array(3 * plane)
  const rgb = new Float64Array(3)
  for (let ty = 0; ty < n; ty++) {
    const y0 = Math.floor((ty * height) / n)
    const y1 = Math.max(y0 + 1, Math.floor(((ty + 1) * height) / n))
    for (let tx = 0; tx < n; tx++) {
      const x0 = Math.floor((tx * width) / n)
      const x1 = Math.max(x0 + 1, Math.floor(((tx + 1) * width) / n))
      let r = 0
      let g = 0
      let b = 0
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) {
          const i = (y * width + x) * 4
          r += data[i]!
          g += data[i + 1]!
          b += data[i + 2]!
        }
      const count = (y1 - y0) * (x1 - x0)
      const l = lightness(Math.round(r / count), Math.round(g / count), Math.round(b / count))
      labToLinear(l, 0, 0, rgb)
      const grey = Math.min(1, Math.max(0, read(SRGB, rgb[0]!)))
      const p = ty * n + tx
      out[p] = grey
      out[plane + p] = grey
      out[2 * plane + p] = grey
    }
  }
  return out
}

/**
 * The picture coloured: each pixel keeps its own L* and alpha and takes the model's a*b*
 * (`ab`: 2 × 512 × 512, a* then b*), sampled bilinearly at the pixel's place and scaled by
 * `strength` (0 grey, 1 the model's colour, up to 1.5 stronger). A new RGBA buffer.
 */
export function mergeChroma(
  { width, height, data }: Pixels,
  ab: ArrayLike<number>,
  strength = 1,
): Uint8ClampedArray {
  const n = COLORIZE_SIZE
  const plane = n * n
  const out = new Uint8ClampedArray(data.length)
  const rgb = new Float64Array(3)
  // each column's place in the model's grid (the pixel's centre, clamped to the edge pixels'
  // centres): its two neighbours and the weight of the right one
  const left = new Int32Array(width)
  const right = new Int32Array(width)
  const weight = new Float32Array(width)
  for (let x = 0; x < width; x++) {
    const sx = Math.min(n - 1, Math.max(0, ((x + 0.5) * n) / width - 0.5))
    left[x] = Math.floor(sx)
    right[x] = Math.min(n - 1, left[x]! + 1)
    weight[x] = sx - left[x]!
  }
  for (let y = 0; y < height; y++) {
    const sy = Math.min(n - 1, Math.max(0, ((y + 0.5) * n) / height - 0.5))
    const top = Math.floor(sy) * n
    const bottom = Math.min(n - 1, Math.floor(sy) + 1) * n
    const fy = sy - Math.floor(sy)
    const sample = (offset: number, x: number) => {
      const fx = weight[x]!
      const t = ab[offset + top + left[x]!]! * (1 - fx) + ab[offset + top + right[x]!]! * fx
      const b = ab[offset + bottom + left[x]!]! * (1 - fx) + ab[offset + bottom + right[x]!]! * fx
      return t * (1 - fy) + b * fy
    }
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4
      const l = lightness(data[i]!, data[i + 1]!, data[i + 2]!)
      const a = sample(0, x) * strength
      const bStar = sample(plane, x) * strength
      labToLinear(l, a, bStar, rgb)
      if (!inGamut(rgb)) {
        // clipping a colour outside sRGB would change its lightness (near black and white
        // most): halve the way to grey until it fits, so the pixel keeps its own L*
        let low = 0
        let high = 1
        for (let step = 0; step < 10; step++) {
          const mid = (low + high) / 2
          labToLinear(l, a * mid, bStar * mid, rgb)
          if (inGamut(rgb)) low = mid
          else high = mid
        }
        labToLinear(l, a * low, bStar * low, rgb)
      }
      out[i] = Math.round(read(SRGB, rgb[0]!) * 255)
      out[i + 1] = Math.round(read(SRGB, rgb[1]!) * 255)
      out[i + 2] = Math.round(read(SRGB, rgb[2]!) * 255)
      out[i + 3] = data[i + 3]!
    }
  }
  return out
}
