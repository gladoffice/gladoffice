// SPDX-License-Identifier: Apache-2.0
// Plane helpers the analysis shares (docs/spec/living-photo.md, 4.3): float planes of one
// value a pixel, row-major, w × h. Pure: no DOM.
import { resample } from '@gladoffice/cutout/mask'

/** RGBA bytes, 4 a pixel (alpha ignored) */
export type RgbaBytes = ArrayLike<number>

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

/** Hermite step from 0 at `a` to 1 at `b` */
export function smooth(a: number, b: number, v: number): number {
  const t = clamp01((v - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/** mean over a (2r+1)² window, the edges averaged over the part inside; running sums */
export function boxBlur(src: ArrayLike<number>, w: number, h: number, r: number): Float32Array {
  const out = new Float32Array(w * h)
  if (r < 1) {
    for (let i = 0; i < out.length; i++) out[i] = src[i]!
    return out
  }
  const tmp = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const o = y * w
    let sum = 0
    let n = 0
    for (let x = 0; x <= Math.min(r, w - 1); x++, n++) sum += src[o + x]!
    for (let x = 0; x < w; x++) {
      tmp[o + x] = sum / n
      if (x + r + 1 < w) {
        sum += src[o + x + r + 1]!
        n++
      }
      if (x - r >= 0) {
        sum -= src[o + x - r]!
        n--
      }
    }
  }
  // the columns row by row, so memory is read in order
  const col = new Float64Array(w)
  let n = 0
  for (let y = 0; y <= Math.min(r, h - 1); y++, n++)
    for (let x = 0, o = y * w; x < w; x++) col[x]! += tmp[o + x]!
  for (let y = 0; y < h; y++) {
    const o = y * w
    const inv = 1 / n
    for (let x = 0; x < w; x++) out[o + x] = col[x]! * inv
    if (y + r + 1 < h) {
      for (let x = 0, a = (y + r + 1) * w; x < w; x++) col[x]! += tmp[a + x]!
      n++
    }
    if (y - r >= 0) {
      for (let x = 0, d = (y - r) * w; x < w; x++) col[x]! -= tmp[d + x]!
      n--
    }
  }
  return out
}

/** Rec. 601 luma, 0–1 */
export function luminance(rgba: RgbaBytes, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h)
  for (let p = 0; p < out.length; p++)
    out[p] = (0.299 * rgba[p * 4]! + 0.587 * rgba[p * 4 + 1]! + 0.114 * rgba[p * 4 + 2]!) / 255
  return out
}

/** sRGB byte to linear light */
const LINEAR = new Float32Array(256).map((_, i) => {
  const c = i / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
})
const f = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 / 116) * t + 16 / 116)

/** CIE L*a*b* (D65), 3 values a pixel, interleaved */
export function toLab(rgba: RgbaBytes, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h * 3)
  for (let p = 0; p < w * h; p++) {
    const r = LINEAR[rgba[p * 4]! | 0]!
    const g = LINEAR[rgba[p * 4 + 1]! | 0]!
    const b = LINEAR[rgba[p * 4 + 2]! | 0]!
    const fx = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047)
    const fy = f(0.2126 * r + 0.7152 * g + 0.0722 * b)
    const fz = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
    out[p * 3] = 116 * fy - 16
    out[p * 3 + 1] = 500 * (fx - fy)
    out[p * 3 + 2] = 200 * (fy - fz)
  }
  return out
}

/** the photo shrunk to `long` px on its long side (never grown): colour planes 0–1 and luma */
export interface Grid {
  w: number
  h: number
  r: Float32Array
  g: Float32Array
  b: Float32Array
  L: Float32Array
}

export function toGrid(rgba: RgbaBytes, width: number, height: number, long: number): Grid {
  const s = Math.min(1, long / Math.max(width, height))
  const w = Math.max(8, Math.round(width * s))
  const h = Math.max(8, Math.round(height * s))
  const rgb = new Float32Array(width * height * 3)
  for (let p = 0; p < width * height; p++) {
    rgb[p * 3] = rgba[p * 4]! / 255
    rgb[p * 3 + 1] = rgba[p * 4 + 1]! / 255
    rgb[p * 3 + 2] = rgba[p * 4 + 2]! / 255
  }
  const small = resample(rgb, width, height, 3, w, h)
  const n = w * h
  const grid = {
    w,
    h,
    r: new Float32Array(n),
    g: new Float32Array(n),
    b: new Float32Array(n),
    L: new Float32Array(n),
  }
  for (let i = 0; i < n; i++) {
    const r = (grid.r[i] = small[i * 3]!)
    const g = (grid.g[i] = small[i * 3 + 1]!)
    const b = (grid.b[i] = small[i * 3 + 2]!)
    grid.L[i] = 0.299 * r + 0.587 * g + 0.114 * b
  }
  return grid
}

/** a plane resized to `toW × toH` (area when shrinking, bilinear when growing) */
export function resize(plane: ArrayLike<number>, w: number, h: number, toW: number, toH: number) {
  return resample(plane, w, h, 1, toW, toH)
}

/** 3 × 3 Sobel gradients, edges clamped, scaled so a 0→1 step gives 1 */
export function sobel(L: Float32Array, w: number, h: number) {
  const gx = new Float32Array(w * h)
  const gy = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    const u = Math.max(0, y - 1) * w
    const c = y * w
    const d = Math.min(h - 1, y + 1) * w
    for (let x = 0; x < w; x++) {
      const l = Math.max(0, x - 1)
      const r = Math.min(w - 1, x + 1)
      gx[c + x] =
        (L[u + r]! + 2 * L[c + r]! + L[d + r]! - L[u + l]! - 2 * L[c + l]! - L[d + l]!) / 8
      gy[c + x] =
        (L[d + l]! + 2 * L[d + x]! + L[d + r]! - L[u + l]! - 2 * L[u + x]! - L[u + r]!) / 8
    }
  }
  return { gx, gy }
}

/** the value below which a share `q` of the plane lies */
export function percentile(values: Float32Array, q: number): number {
  const s = Float32Array.from(values).sort()
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!
}

/** the 4-neighbours of pixel `p` (of `n` in rows of `w`) written to `out`; returns how many */
export function neighbours(p: number, w: number, n: number, out: Int32Array): number {
  let k = 0
  const x = p % w
  if (x > 0) out[k++] = p - 1
  if (x < w - 1) out[k++] = p + 1
  if (p >= w) out[k++] = p - w
  if (p < n - w) out[k++] = p + w
  return k
}

/** the grid's colour planes box-blurred by `r` */
export function blurRgb(G: Grid, r: number) {
  return {
    r: boxBlur(G.r, G.w, G.h, r),
    g: boxBlur(G.g, G.w, G.h, r),
    b: boxBlur(G.b, G.w, G.h, r),
  }
}
export type Rgb = ReturnType<typeof blurRgb>

/** 4-connected components of the set pixels: a label a pixel (−1 off) and each one's size */
export function components(on: ArrayLike<number>, w: number, h: number) {
  const label = new Int32Array(w * h).fill(-1)
  const sizes: number[] = []
  const stack = new Int32Array(w * h)
  const nb = new Int32Array(4)
  for (let i = 0; i < w * h; i++) {
    if (!on[i] || label[i]! >= 0) continue
    const id = sizes.length
    let size = 0
    let top = 0
    label[i] = id
    stack[top++] = i
    while (top) {
      const p = stack[--top]!
      size++
      for (let k = neighbours(p, w, w * h, nb); k--;) {
        const q = nb[k]!
        if (on[q] && label[q]! < 0) {
          label[q] = id
          stack[top++] = q
        }
      }
    }
    sizes.push(size)
  }
  return { label, sizes }
}

/** set the holes of a binary mask that are at most `maxArea` and do not touch the border */
export function fillHoles(mask: Uint8Array, w: number, h: number, maxArea: number): void {
  const inv = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) inv[i] = mask[i] ? 0 : 1
  const { label, sizes } = components(inv, w, h)
  const border = new Set<number>()
  for (let x = 0; x < w; x++) {
    border.add(label[x]!)
    border.add(label[(h - 1) * w + x]!)
  }
  for (let y = 0; y < h; y++) {
    border.add(label[y * w]!)
    border.add(label[y * w + w - 1]!)
  }
  for (let i = 0; i < w * h; i++) {
    const l = label[i]!
    if (l >= 0 && !border.has(l) && sizes[l]! <= maxArea) mask[i] = 1
  }
}

/** clear the components of a binary mask smaller than `minArea` */
export function dropSmall(mask: Uint8Array, w: number, h: number, minArea: number): void {
  const { label, sizes } = components(mask, w, h)
  for (let i = 0; i < w * h; i++) if (mask[i] && sizes[label[i]!]! < minArea) mask[i] = 0
}

/** a 0–1 plane as bytes 0–255 */
export function toBytes(plane: ArrayLike<number>): Uint8ClampedArray {
  const out = new Uint8ClampedArray(plane.length)
  for (let i = 0; i < out.length; i++) out[i] = Math.round(plane[i]! * 255)
  return out
}
