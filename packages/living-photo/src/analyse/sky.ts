// SPDX-License-Identifier: Apache-2.0
// The sky (docs/spec/living-photo.md, 4.3): region growing from the top edge's smooth
// pixels through small colour steps, never below a confident horizon, small holes (clouds,
// the sun, birds) filled. Pure: no DOM.
import { clamp01, dropSmall, fillHoles, neighbours, smooth, type Grid, type Rgb } from './planes'

export interface SkyFound {
  mask: Uint8Array
  /** share of the grid */
  coverage: number
  confidence: number
}

/**
 * `T` is the texture (blurred gradient magnitude), `mag` the gradient magnitude of the
 * smoothed luma, `B1` the colours blurred by 1 px, `below(x, y)` whether a grid pixel lies
 * under a confident horizon.
 */
export function growSky(
  G: Grid,
  T: Float32Array,
  mag: Float32Array,
  B1: Rgb,
  below: (x: number, y: number) => boolean,
  notes: string[],
): SkyFound {
  const { w, h } = G
  const n = w * h
  const seedBand = Math.max(2, Math.round(h * 0.06))
  const seedT = Array.from(T.subarray(0, seedBand * w)).sort((a, b) => a - b)
  const tT = Math.min(0.09, Math.max(0.02, 3 * seedT[seedT.length >> 1]!))
  const sky = new Uint8Array(n)
  const stack = new Int32Array(n)
  let top = 0
  const allowed = (i: number) => T[i]! <= tT && !below(i % w, Math.floor(i / w))
  for (let i = 0; i < seedBand * w; i++)
    if (allowed(i)) {
      sky[i] = 1
      stack[top++] = i
    }
  const step = 0.045
  const nb = new Int32Array(4)
  while (top) {
    const p = stack[--top]!
    for (let k = neighbours(p, w, n, nb); k--;) {
      const q = nb[k]!
      if (sky[q] || !allowed(q)) continue
      const d = Math.max(
        Math.abs(B1.r[p]! - B1.r[q]!),
        Math.abs(B1.g[p]! - B1.g[q]!),
        Math.abs(B1.b[p]! - B1.b[q]!),
      )
      if (d < step) {
        sky[q] = 1
        stack[top++] = q
      }
    }
  }
  dropSmall(sky, w, h, n * 0.004)
  fillHoles(sky, w, h, n * 0.04)
  let area = 0
  for (let i = 0; i < n; i++) area += sky[i]!
  const coverage = area / n
  if (!area) {
    notes.push('sky: no smooth seed at the top edge')
    return { mask: sky, coverage, confidence: 0 }
  }
  // confidence: a crisp boundary (the strongest step next to each boundary pixel), a smooth
  // inside, a plausible area and no leak to the bottom edge
  let bSum = 0
  let bN = 0
  let inT = 0
  let outT = 0
  let leak = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (sky[i]) inT += T[i]!
      else outT += T[i]!
      if (y === h - 1 && sky[i]) leak++
      if (!sky[i] || x < 2 || x > w - 3 || y < 2 || y > h - 3) continue
      if (sky[i - 1] && sky[i + 1] && sky[i - w] && sky[i + w]) continue
      let m = 0
      for (let dy = -2; dy <= 2; dy++)
        for (let dx = -2; dx <= 2; dx++) m = Math.max(m, mag[i + dy * w + dx]!)
      bSum += m
      bN++
    }
  let meanMag = 0
  for (let i = 0; i < n; i++) meanMag += mag[i]!
  meanMag /= n
  const crisp = clamp01((bSum / Math.max(1, bN) / (meanMag + 1e-4) - 1) / 2)
  const homog = clamp01(1 - inT / area / (outT / Math.max(1, n - area) + 1e-4))
  const plausible = smooth(0.02, 0.1, coverage) * (1 - smooth(0.85, 0.97, coverage))
  const confidence = clamp01((0.5 * crisp + 0.3 * homog + 0.2) * plausible * (1 - leak / w))
  notes.push(`sky crisp ${crisp.toFixed(2)} homog ${homog.toFixed(2)} tT ${tT.toFixed(3)}`)
  return { mask: sky, coverage, confidence }
}
