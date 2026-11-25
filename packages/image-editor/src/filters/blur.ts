// SPDX-License-Identifier: Apache-2.0
// The Gaussian blur under Gaussian blur and Unsharp mask (docs/spec/image-editor.md, More
// adjustments and filters): separable, a true kernel for small radii and three box passes
// for large ones (the same cost at any radius), on premultiplied alpha so a transparent
// neighbour does not darken the edge. The edges repeat the border pixels.
import type { Pixels } from '../pixels'

/** keeps `v` within [lo, hi]; not a number gives `lo` */
export const within = (v: unknown, lo: number, hi: number): number => {
  const n = Number(v)
  return n >= lo ? Math.min(n, hi) : lo
}

/** blurs a line of `len` values from `a`; returns the buffer holding the result (`a` or `b`) */
type Line = (a: Float32Array, b: Float32Array, len: number) => Float32Array

/** a normalised Gaussian kernel of radius ceil(3σ) */
function kernelLine(sigma: number): Line {
  const r = Math.ceil(sigma * 3)
  const k = Float32Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)))
  const sum = k.reduce((s, v) => s + v, 0)
  for (let i = 0; i < k.length; i++) k[i]! /= sum
  return (a, b, len) => {
    for (let i = 0; i < len; i++) {
      let v = 0
      for (let j = -r; j <= r; j++) v += k[j + r]! * a[Math.min(len - 1, Math.max(0, i + j))]!
      b[i] = v
    }
    return b
  }
}

/** three box passes whose sizes approximate σ (Kovesi's widths) */
function boxesLine(sigma: number): Line {
  const n = 3
  let lower = Math.floor(Math.sqrt((12 * sigma * sigma) / n + 1))
  if (lower % 2 === 0) lower--
  const m = Math.round((12 * sigma * sigma - n * lower * lower - 4 * n * lower - 3 * n) / (-4 * lower - 4))
  const radii = Array.from({ length: n }, (_, i) => ((i < m ? lower : lower + 2) - 1) / 2)
  return (a, b, len) => {
    let from = a
    let to = b
    for (const r of radii) {
      const last = len - 1
      const scale = 1 / (2 * r + 1)
      let sum = 0
      for (let j = -r; j <= r; j++) sum += from[Math.min(last, Math.max(0, j))]!
      to[0] = sum * scale
      for (let i = 1; i < len; i++) {
        sum += from[Math.min(last, i + r)]! - from[Math.max(0, i - r - 1)]!
        to[i] = sum * scale
      }
      ;[from, to] = [to, from]
    }
    return from
  }
}

/** blurs a plane of width × height values in place */
function blurPlane(plane: Float32Array, width: number, height: number, line: Line): void {
  const size = Math.max(width, height)
  const a = new Float32Array(size)
  const b = new Float32Array(size)
  for (let y = 0; y < height; y++) {
    const row = plane.subarray(y * width, y * width + width)
    a.set(row)
    row.set(line(a, b, width).subarray(0, width))
  }
  for (let x = 0; x < width; x++) {
    for (let y = 0; y < height; y++) a[y] = plane[y * width + x]!
    const out = line(a, b, height)
    for (let y = 0; y < height; y++) plane[y * width + x] = out[y]!
  }
}

/** blurs a plane of `width` × `height` values in place, with standard deviation `sigma` (px) */
export function blurValues(plane: Float32Array, width: number, height: number, sigma: number): void {
  blurPlane(plane, width, height, sigma < 2.5 ? kernelLine(sigma) : boxesLine(sigma))
}

/** writes `src` blurred with standard deviation `radius` (px) to `dst`; `progress` hears the share done after each plane */
export function gaussian(src: Pixels, dst: Pixels, radius: number, progress?: (share: number) => void): void {
  const { width, height } = src
  const n = width * height
  const s = src.data
  const d = dst.data
  const line = radius < 2.5 ? kernelLine(radius) : boxesLine(radius)
  const alpha = new Float32Array(n)
  for (let i = 0; i < n; i++) alpha[i] = s[i * 4 + 3]!
  blurPlane(alpha, width, height, line)
  progress?.(0.25)
  const plane = new Float32Array(n)
  for (let c = 0; c < 3; c++) {
    for (let i = 0; i < n; i++) plane[i] = s[i * 4 + c]! * s[i * 4 + 3]!
    blurPlane(plane, width, height, line)
    progress?.(0.5 + c * 0.25)
    for (let i = 0; i < n; i++) d[i * 4 + c] = alpha[i]! > 0 ? plane[i]! / alpha[i]! : 0
  }
  for (let i = 0; i < n; i++) d[i * 4 + 3] = alpha[i]!
}
