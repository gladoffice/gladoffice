// SPDX-License-Identifier: Apache-2.0
// Water (docs/spec/living-photo.md, 4.3), offered only when the detector is sure (owner
// decision: water mostly comes from the brush). A pixel's water score is the largest of
// horizontal ripples, mirror symmetry about the horizon, the sky's colour and a blue-cyan
// hue, times one minus how much it looks like land; the region grows from the band under
// the horizon. It stays empty unless the horizon is confident, the band under the horizon
// shows ripples or a reflection (the "no water" check) and the region's score is high.
import {
  boxBlur,
  clamp01,
  dropSmall,
  fillHoles,
  neighbours,
  smooth,
  type Grid,
  type Rgb,
} from './planes'
import type { HorizonFound } from './horizon'

export const WATER_MIN = { horizon: 0.6, band: 0.7, confidence: 0.5 } as const

export interface WaterFound {
  mask: Uint8Array
  coverage: number
  confidence: number
}

export interface WaterInput {
  G: Grid
  /** texture (blurred gradient magnitude) */
  T: Float32Array
  /** horizontal and vertical gradient energy (blurred squares) */
  Ex: Float32Array
  Ey: Float32Array
  /** the colours blurred by 1 and 3 px */
  B1: Rgb
  B3: Rgb
  sky: Uint8Array
  hz: HorizonFound
}

export function findWater(
  { G, T, Ex, Ey, B1, B3, sky, hz }: WaterInput,
  notes: string[],
): WaterFound {
  const { w, h } = G
  const n = w * h
  const mask = new Uint8Array(n)
  const none = (why: string): WaterFound => {
    notes.push(`water: ${why}`)
    return { mask, coverage: 0, confidence: 0 }
  }
  if (hz.confidence < WATER_MIN.horizon) return none('the horizon is not confident')
  const lineAt = (x: number) => hz.row + hz.slope * (x - w / 2)
  // the sky's colour just above the horizon
  let sr = 0
  let sg = 0
  let sb = 0
  let sn = 0
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!sky[i] || y < lineAt(x) - h * 0.15) continue
      sr += G.r[i]!
      sg += G.g[i]!
      sb += G.b[i]!
      sn++
    }
  const { r: R3, g: G3, b: B3s } = B3
  const chroma = (r: number, g: number, b: number) => {
    const s = r + g + b + 1e-3
    return [r / s, g / s] as const
  }
  const skyC = sn ? chroma(sr / sn, sg / sn, sb / sn) : null
  const skyLum = sn ? (0.299 * sr + 0.587 * sg + 0.114 * sb) / sn : 0
  const score = new Float32Array(n)
  const reflect = new Float32Array(n)
  const landness = new Float32Array(n)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const below = y - lineAt(x)
      if (sky[i] || below < 0) continue
      const energy = Ex[i]! + Ey[i]!
      const an = (Ey[i]! - Ex[i]!) / (energy + 1e-6)
      const A = smooth(0.15, 0.55, an) * smooth(0.00002, 0.0002, energy)
      let S = 0
      const my = Math.round(lineAt(x) - below)
      if (my >= 0 && below > 1) {
        const j = my * w + x
        const d = Math.sqrt(
          (R3[i]! - R3[j]!) ** 2 + (G3[i]! - G3[j]!) ** 2 + (B3s[i]! - B3s[j]!) ** 2,
        )
        S = Math.exp(-((d / 0.07) ** 2)) * smooth(0, 3, below)
      }
      let C = 0
      if (skyC) {
        const c = chroma(R3[i]!, G3[i]!, B3s[i]!)
        const lum = 0.299 * R3[i]! + 0.587 * G3[i]! + 0.114 * B3s[i]!
        const dc = Math.sqrt((c[0] - skyC[0]) ** 2 + (c[1] - skyC[1]) ** 2)
        C = Math.exp(-((dc / 0.04) ** 2)) * Math.exp(-(((lum - skyLum) / 0.35) ** 2))
      }
      const r = G.r[i]!
      const g = G.g[i]!
      const b = G.b[i]!
      const blue =
        smooth(0, 0.1, (g + b) / 2 - r) * smooth(0.05, 0.15, Math.max(r, g, b) - Math.min(r, g, b))
      const green = smooth(0.02, 0.08, g - Math.max(r, b))
      const rough = smooth(0.06, 0.14, T[i]!) * (1 - smooth(0.1, 0.4, an))
      const land = Math.max(green * (1 - A), rough)
      reflect[i] = Math.max(A, S)
      landness[i] = land
      score[i] = Math.max(A, S, 0.7 * C, 0.6 * blue) * (1 - land)
    }
  // the "no water" check on the band under the horizon
  let bandE = 0
  let bandLand = 0
  let bandN = 0
  const depth = Math.max(3, Math.round(h * 0.06))
  for (let x = 0; x < w; x++)
    for (let d = 5; d <= depth + 4; d++) {
      const y = Math.round(lineAt(x) + d)
      if (y < 0 || y >= h) continue
      const i = y * w + x
      if (sky[i]) continue
      bandE += reflect[i]!
      bandLand += landness[i]!
      bandN++
    }
  if (!bandN) return none('nothing under the horizon')
  bandE /= bandN
  bandLand /= bandN
  notes.push(`water band ripples/reflection ${bandE.toFixed(2)} land ${bandLand.toFixed(2)}`)
  if (bandE < WATER_MIN.band || bandLand > 0.5)
    return none('no ripples or reflection under the horizon')
  const sc = boxBlur(score, w, h, 2)
  const stack = new Int32Array(n)
  let top = 0
  let mr = 0
  let mg = 0
  let mb = 0
  let mn = 0
  for (let x = 0; x < w; x++)
    for (let d = 1; d <= Math.max(3, h * 0.03); d++) {
      const y = Math.round(lineAt(x) + d)
      if (y < 0 || y >= h) continue
      const i = y * w + x
      if (sc[i]! > 0.45 && !mask[i]) {
        mask[i] = 1
        stack[top++] = i
        mr += R3[i]!
        mg += G3[i]!
        mb += B3s[i]!
        mn++
      }
    }
  if (mn) {
    mr /= mn
    mg /= mn
    mb /= mn
  }
  const nb = new Int32Array(4)
  while (top) {
    const p = stack[--top]!
    for (let k = neighbours(p, w, n, nb); k--;) {
      const q = nb[k]!
      if (mask[q] || sky[q] || sc[q]! < 0.35) continue
      const qx = q % w
      if ((q - qx) / w < lineAt(qx)) continue
      const step = Math.max(
        Math.abs(B1.r[p]! - B1.r[q]!),
        Math.abs(B1.g[p]! - B1.g[q]!),
        Math.abs(B1.b[p]! - B1.b[q]!),
      )
      const drift = Math.sqrt((R3[q]! - mr) ** 2 + (G3[q]! - mg) ** 2 + (B3s[q]! - mb) ** 2)
      if (step < 0.07 && drift < 0.18) {
        mask[q] = 1
        stack[top++] = q
      }
    }
  }
  const major = boxBlur(mask, w, h, 1)
  for (let i = 0; i < n; i++) mask[i] = major[i]! > 0.5 ? 1 : 0
  dropSmall(mask, w, h, n * 0.01)
  fillHoles(mask, w, h, n * 0.01)
  let area = 0
  let sum = 0
  for (let i = 0; i < n; i++)
    if (mask[i]) {
      area++
      sum += score[i]!
    }
  if (!area) return none('no region grew')
  const mean = sum / area
  const coverage = area / n
  const confidence =
    clamp01((mean - 0.3) / 0.4) *
    smooth(0.02, 0.08, coverage) *
    (0.5 + 0.5 * hz.confidence) *
    smooth(WATER_MIN.band, 0.85, bandE)
  notes.push(`water mean score ${mean.toFixed(2)} confidence ${confidence.toFixed(2)}`)
  if (confidence < WATER_MIN.confidence) {
    mask.fill(0)
    return { mask, coverage: 0, confidence }
  }
  return { mask, coverage, confidence }
}
