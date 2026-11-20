// SPDX-License-Identifier: Apache-2.0
// Detect (docs/spec/living-photo.md, 4.3): horizon, sun, sky and water from an RGBA photo,
// on a grid of WORK_SIDE px, with the masks guided-feathered back to the photo's size.
// Pure: no DOM; runs in a worker and in Node.
import { featherer } from './feather'
import { findHorizon, refineHorizon } from './horizon'
import {
  blurRgb,
  boxBlur,
  luminance,
  resize,
  sobel,
  toBytes,
  toGrid,
  type RgbaBytes,
} from './planes'
import { growSky } from './sky'
import { findSun } from './sun'
import { findWater } from './water'

/** the analysis grid's long side, px */
export const WORK_SIDE = 320

/** below these confidences the detector reports nothing (water: see water.ts WATER_MIN) */
export const DETECT_MIN = { horizon: 0.35, sun: 0.5, sky: 0.2 } as const

export interface Detection {
  /** where the horizon crosses the middle, 0–1 of the height; null when not confident */
  horizon: number | null
  /** the sun's centre, 0–1 of the photo; null when not confident */
  sun: [number, number] | null
  /** 0–255 a pixel at the photo's w × h, feathered; empty when not confident */
  masks: { water: Uint8ClampedArray; sky: Uint8ClampedArray }
  /** 0–1 each */
  confidence: { horizon: number; sun: number; sky: number; water: number }
  /** what the detector measured, for tuning */
  notes: string[]
}

export function detect(rgba: RgbaBytes, w: number, h: number): Detection {
  const notes: string[] = []
  const G = toGrid(rgba, w, h, WORK_SIDE)
  const gw = G.w
  const gh = G.h
  const n = gw * gh
  const Lb = boxBlur(G.L, gw, gh, 1)
  const { gx, gy } = sobel(Lb, gw, gh)
  const mag = new Float32Array(n)
  for (let i = 0; i < n; i++) mag[i] = Math.sqrt(gx[i]! ** 2 + gy[i]! ** 2)
  // texture and ripple energy on the unblurred grid, so fine ripples count
  const raw = sobel(G.L, gw, gh)
  const rmag = new Float32Array(n)
  const rx2 = new Float32Array(n)
  const ry2 = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    rmag[i] = Math.sqrt(raw.gx[i]! ** 2 + raw.gy[i]! ** 2)
    rx2[i] = raw.gx[i]! ** 2
    ry2[i] = raw.gy[i]! ** 2
  }
  const T = boxBlur(rmag, gw, gh, 2)
  const Ex = boxBlur(rx2, gw, gh, 3)
  const Ey = boxBlur(ry2, gw, gh, 3)

  const hz = findHorizon(G, gx, gy, notes)
  const hzOk = hz.confidence >= DETECT_MIN.horizon
  const below = (x: number, y: number) => hzOk && y > hz.row + hz.slope * (x - gw / 2) + 0.5
  const above = (x: number, y: number) => hzOk && !below(x, y)
  const B1 = blurRgb(G, 1)
  const sky = growSky(G, T, mag, B1, below, notes)
  const water = findWater({ G, T, Ex, Ey, B1, B3: blurRgb(G, 3), sky: sky.mask, hz }, notes)
  const sun = findSun(G, sky.mask, below, above, notes)

  let feather: ReturnType<typeof featherer> | null = null
  const full = (mask: Uint8Array, keep: boolean) => {
    if (!keep) return new Uint8ClampedArray(w * h)
    feather ??= featherer(luminance(rgba, w, h), w, h)
    return toBytes(feather(resize(boxBlur(mask, gw, gh, 1), gw, gh, w, h)))
  }
  const sy = h / gh
  const horizon = hzOk
    ? refineHorizon(rgba, w, h, (hz.row + 0.5) * sy - 0.5, hz.slope, 2.5 * sy) / h
    : null
  const sunConf = sun?.confidence ?? 0
  return {
    horizon,
    sun: sun && sunConf >= DETECT_MIN.sun ? [(sun.x + 0.5) / gw, (sun.y + 0.5) / gh] : null,
    masks: {
      water: full(water.mask, water.coverage > 0),
      sky: full(sky.mask, sky.confidence >= DETECT_MIN.sky),
    },
    confidence: {
      horizon: hz.confidence,
      sun: sunConf,
      sky: sky.confidence,
      water: water.confidence,
    },
    notes,
  }
}
