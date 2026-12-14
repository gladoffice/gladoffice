// SPDX-License-Identifier: Apache-2.0
// Paper grain and tip masks as sampled maps (docs/spec/image-editor.md, Brush engine › Tip
// masks, Paper grain).

/** a grayscale map, one byte a pixel, rows top to bottom */
export interface GrayMap {
  width: number
  height: number
  data: Uint8Array
}

/**
 * The grain under canvas pixel (x, y) (picture pixels; a pixel's centre is +0.5), 0–1. Only
 * the place and `scale` (picture pixels a grain texel spans) matter, never the dab or the
 * stroke, so strokes over each other meet the same paper. The map tiles: wrapping, bilinear.
 */
export function sampleGrain(map: GrayMap, x: number, y: number, scale: number): number {
  const { width: w, height: h, data } = map
  const u = x / scale - 0.5
  const v = y / scale - 0.5
  const x0 = Math.floor(u)
  const y0 = Math.floor(v)
  const fx = u - x0
  const fy = v - y0
  const wrap = (n: number, m: number) => ((n % m) + m) % m
  const xa = wrap(x0, w)
  const xb = wrap(x0 + 1, w)
  const ya = wrap(y0, h) * w
  const yb = wrap(y0 + 1, h) * w
  const top = data[ya + xa]! + (data[ya + xb]! - data[ya + xa]!) * fx
  const bottom = data[yb + xa]! + (data[yb + xb]! - data[yb + xa]!) * fx
  return (top + (bottom - top) * fy) / 255
}

/** a dab's coverage `cov` on grain `g` (both 0–1): the valleys lose `amount` × their depth */
export function grainCoverage(cov: number, g: number, amount: number): number {
  return Math.max(0, cov - amount * (1 - g))
}

/**
 * The tip mask at (u, v), the tip's own place, −1 to 1 across the mask (u along the tip's long
 * axis), 0–1; 0 outside. Bilinear, the texels past the edge reading as 0.
 */
export function sampleTip(map: GrayMap, u: number, v: number): number {
  const { width: w, height: h, data } = map
  const x = ((u + 1) * w) / 2 - 0.5
  const y = ((v + 1) * h) / 2 - 0.5
  if (Math.abs(u) > 1 || Math.abs(v) > 1) return 0
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const fx = x - x0
  const fy = y - y0
  const at = (i: number, j: number) => (i < 0 || j < 0 || i >= w || j >= h ? 0 : data[j * w + i]!)
  const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * fx
  const bottom = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * fx
  return (top + (bottom - top) * fy) / 255
}
