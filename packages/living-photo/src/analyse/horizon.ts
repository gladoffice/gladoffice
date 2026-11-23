// SPDX-License-Identifier: Apache-2.0
// The horizon (docs/spec/living-photo.md, 4.3): a Hough vote of horizontal edges within
// ±3°, scored by the columns the line covers times the colour difference of the bands above
// and below, then sharpened on the full-size photo. Pure: no DOM.
import { clamp01, percentile, smooth, type Grid, type RgbaBytes } from './planes'

export interface HorizonFound {
  /** the grid row where the line crosses the middle column */
  row: number
  /** dy / dx */
  slope: number
  /** share of the columns with a horizontal edge on the line */
  coverage: number
  confidence: number
}

export function findHorizon(
  G: Grid,
  gx: Float32Array,
  gy: Float32Array,
  notes: string[],
): HorizonFound {
  const { w, h } = G
  const e = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) e[i] = Math.max(0, Math.abs(gy[i]!) - Math.abs(gx[i]!))
  const t = Math.max(percentile(e, 0.9), 0.012)
  const on = new Uint8Array(w * h)
  for (let i = w; i < w * (h - 1); i++) on[i] = Math.max(e[i]!, e[i - w]!, e[i + w]!) >= t ? 1 : 0
  const yMin = Math.floor(0.08 * h)
  const yMax = Math.ceil(0.95 * h)
  // the colour difference of the band above and the band below each row
  const rows = [G.r, G.g, G.b].map((plane) => {
    const mean = new Float32Array(h)
    for (let y = 0; y < h; y++) {
      let s = 0
      for (let x = 0; x < w; x++) s += plane[y * w + x]!
      mean[y] = s / w
    }
    return mean
  })
  const band = Math.max(3, Math.round(h * 0.04))
  const split = new Float32Array(h)
  for (let y = band + 1; y < h - band - 1; y++) {
    let d = 0
    for (const mean of rows) {
      let a = 0
      let b = 0
      for (let k = 2; k <= band; k++) {
        a += mean[y - k]!
        b += mean[y + k]!
      }
      d += Math.abs(a - b) / (band - 1)
    }
    split[y] = d
  }
  // the split counts fully from 0.15, and the row with the largest split wins a tie (ripples
  // under a horizon cover every column too)
  let maxSplit = 1e-6
  for (let y = 0; y < h; y++) maxSplit = Math.max(maxSplit, split[y]!)
  const splitScore = split.map(
    (s) => (0.4 + 0.6 * clamp01(s / 0.15)) * (0.8 + 0.2 * (s / maxSplit)),
  )
  let best = { score: -1, slope: 0, row: 0, coverage: 0 }
  const scores: { score: number; row: number }[] = []
  const hits = new Float32Array(h)
  for (let deg = -3; deg <= 3.001; deg += 0.25) {
    const slope = Math.tan((deg * Math.PI) / 180)
    hits.fill(0)
    for (let x = 0; x < w; x++) {
      const off = slope * (x - w / 2)
      for (let row = yMin; row < yMax; row++) {
        const y = Math.round(row + off)
        if (y >= 1 && y < h - 1 && on[y * w + x]) hits[row]!++
      }
    }
    const tilt = 1 - (0.15 * Math.abs(deg)) / 3
    for (let row = yMin; row < yMax; row++) {
      const coverage = hits[row]! / w
      const score = coverage * splitScore[row]! * tilt
      scores.push({ score, row })
      if (score > best.score) best = { score, slope, row, coverage }
    }
  }
  let second = 0
  for (const c of scores)
    if (Math.abs(c.row - best.row) > h * 0.05 && c.score > second) second = c.score
  const margin = best.score > 0 ? 1 - second / best.score : 0
  const confidence =
    clamp01((best.coverage - 0.25) / 0.45) *
    clamp01(0.4 + margin) *
    smooth(0.02, 0.08, split[best.row]!)
  notes.push(
    `horizon coverage ${best.coverage.toFixed(2)} split ${split[best.row]!.toFixed(3)} margin ${margin.toFixed(2)}`,
  )
  return { row: best.row, slope: best.slope, coverage: best.coverage, confidence }
}

/** the line's y (full-size px) sharpened within ±`search` px where luma steps most */
export function refineHorizon(
  rgba: RgbaBytes,
  W: number,
  H: number,
  y0: number,
  slope: number,
  search: number,
): number {
  const lum = (x: number, y: number) => {
    const i = (Math.min(H - 1, Math.max(0, y)) * W + x) * 4
    return (0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!) / 255
  }
  let bestY = y0
  let bestV = -1
  for (let d = -search; d <= search; d += 0.5) {
    let v = 0
    for (let k = 0; k < 200; k++) {
      const x = Math.floor(((k + 0.5) / 200) * W)
      const y = Math.round(y0 + d + slope * (x - W / 2))
      v += Math.abs(lum(x, y + 1) - lum(x, y - 1))
    }
    if (v > bestV) {
      bestV = v
      bestY = y0 + d
    }
  }
  return bestY
}
