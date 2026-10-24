// SPDX-License-Identifier: Apache-2.0
// The idea of hue-shifted shades is from uilianks/pxl `shades` (MIT); see NOTICE.
/**
 * Shades (docs/spec/editors.md, Shades and procedural textures): a ramp of 5–9 colours
 * made from one, worked out in OKLCH so the steps are perceptually even. Shadows turn
 * cool and more saturated, lights warm and paler; every step is clamped to sRGB.
 */
import type { ArtboardDocument, ColorRamp } from '../types'
import { formatColor, parseColor } from './color'

export type Oklch = [l: number, c: number, h: number]

const toLinear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
const toGamma = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)

/** linear sRGB (0–1 each) of an OKLCH colour, possibly out of gamut */
function oklchToLinear([l, c, h]: Oklch): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180)
  const b = c * Math.sin((h * Math.PI) / 180)
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ]
}

/** a `#rrggbb` (or any colour `parseColor` reads) in OKLCH; hue 0 for greys */
export function hexToOklch(color: string): Oklch {
  const p = parseColor(color) ?? { r: 0, g: 0, b: 0, a: 1 }
  const r = toLinear(p.r / 255)
  const g = toLinear(p.g / 255)
  const b = toLinear(p.b / 255)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const C = Math.hypot(A, B)
  const H = C < 1e-4 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360
  return [L, C, H]
}

const inGamut = (rgb: number[]) => rgb.every((v) => v >= -1e-4 && v <= 1 + 1e-4)

/** the most chroma sRGB holds at lightness `l` and hue `h` (a binary search, up to `c`) */
export function maxChroma(l: number, h: number, c = 0.4): number {
  let lo = 0
  let hi = c
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    if (inGamut(oklchToLinear([l, mid, h]))) lo = mid
    else hi = mid
  }
  return lo
}

/** the OKLCH colour as `#rrggbb`, its chroma lowered (same L and hue) until it fits sRGB */
export function oklchToHex([l, c, h]: Oklch): string {
  let rgb = oklchToLinear([l, c, h])
  if (!inGamut(rgb)) rgb = oklchToLinear([l, maxChroma(l, h, c), h])
  const hex = (v: number) =>
    Math.round(Math.min(1, Math.max(0, toGamma(Math.min(1, Math.max(0, v))))) * 255)
      .toString(16)
      .padStart(2, '0')
  return `#${rgb.map(hex).join('')}`
}

/** OKLCH hue of cool shadows (blue) and warm lights (yellow) */
export const COOL_HUE = 264
export const WARM_HUE = 85
/** the most the hue turns, at the ends of a ramp */
const MAX_SHIFT = 24

/** signed shortest turn from hue `a` to hue `b`, in −180..180 */
export const hueTurn = (a: number, b: number) => ((((b - a) % 360) + 540) % 360) - 180

/** hue `h` turned towards `target` by up to `deg`, never past it */
function turnTowards(h: number, target: number, deg: number): number {
  const turn = hueTurn(h, target)
  const step = Math.sign(turn) * Math.min(Math.abs(turn), deg)
  return (h + step + 360) % 360
}

/**
 * `steps` (5–9) shades of `color`, darkest first; the colour itself is the middle step
 * (with an even count, the one just below the middle).
 */
export function makeRamp(color: string, steps = 7): string[] {
  const n = Math.max(5, Math.min(9, Math.round(steps)))
  const base = parseColor(color)
  if (!base) throw new Error(`not a colour shades can be made from: ${color}`)
  // #rrggbb, its channels rounded and clamped (rgb() may give fractions)
  const own = formatColor({ ...base, a: 1 })
  const [l0, c0, h0] = hexToOklch(own)
  const s0 = Math.min(1, c0 / Math.max(1e-6, maxChroma(l0, h0)))
  const mid = Math.floor((n - 1) / 2)
  const dark = l0 > 0.2 ? Math.max(0.16, l0 * 0.3) : l0 * 0.5
  const light = l0 < 0.95 ? 0.97 : l0 + (1 - l0) * 0.8
  const out: string[] = []
  for (let i = 0; i < n; i++) {
    if (i === mid) {
      out.push(own)
      continue
    }
    // −1 at the darkest, +1 at the lightest
    const d = i < mid ? -(mid - i) / mid : (i - mid) / (n - 1 - mid)
    const l = d < 0 ? l0 + (l0 - dark) * d : l0 + (light - l0) * d
    const h = turnTowards(h0, d < 0 ? COOL_HUE : WARM_HUE, MAX_SHIFT * Math.abs(d))
    // saturation (chroma against the most sRGB holds there) rises in the darks, falls in the lights
    const s = Math.min(1, s0 * (d < 0 ? 1 - 0.25 * d : 1 - 0.65 * d))
    out.push(oklchToHex([l, s * maxChroma(l, h), h]))
  }
  return out
}

/** at most this many ramps in a document */
export const MAX_RAMPS = 8

/** adds the ramp of `color` to the document (replacing one of the same base); its colours */
export function addRamp(doc: ArtboardDocument, color: string, steps = 7): string[] {
  const colors = makeRamp(color, steps)
  const base = colors[Math.floor((colors.length - 1) / 2)]!
  const ramps: ColorRamp[] = (doc.ramps ?? []).filter((r) => r.base !== base)
  ramps.push({ base, colors })
  doc.ramps = ramps.slice(-MAX_RAMPS)
  return colors
}

/** removes the ramp of `base` */
export function removeRamp(doc: ArtboardDocument, base: string): void {
  const ramps = (doc.ramps ?? []).filter((r) => r.base !== base)
  if (ramps.length) doc.ramps = ramps
  else delete doc.ramps
}
