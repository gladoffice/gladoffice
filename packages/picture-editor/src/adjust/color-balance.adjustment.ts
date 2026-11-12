// SPDX-License-Identifier: Apache-2.0
// Colour balance (docs/spec/picture-editor.md, More adjustments): Cyan–Red, Magenta–Green and
// Yellow–Blue (−100 to 100) for the shadows, the midtones and the highlights, each weighted by
// the pixel's lightness; Preserve luminosity keeps each pixel's HSL lightness.
import { clamp } from './maths'
import { defineAdjustment } from './registry'

/** [Cyan–Red, Magenta–Green, Yellow–Blue] */
type Shift = [number, number, number]
type V = { shadows: Shift; midtones: Shift; highlights: Shift; preserveLuminosity: boolean }

const TONES = ['shadows', 'midtones', 'highlights'] as const
const AXES = ['cyanRed', 'magentaGreen', 'yellowBlue'] as const
const unit = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)

/** HSL with lightness `l` and the hue and saturation of (r, g, b) (each 0–1), as 0–255 */
function withLightness(r: number, g: number, b: number, l: number): [number, number, number] {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const l0 = (max + min) / 2
  if (max === min) return [l * 255, l * 255, l * 255]
  const s = l0 > 0.5 ? (max - min) / (2 - max - min) : (max - min) / (max + min)
  // the same hue and saturation at the new lightness: scale the distance from grey
  const c = (1 - Math.abs(2 * l - 1)) * s
  const c0 = max - min
  return [r, g, b].map((v) => (l + ((v - l0) / c0) * c) * 255) as [number, number, number]
}

export default defineAdjustment<V>({
  id: 'colorBalance',
  name: 'colorBalance',
  order: 70,
  defaults: () => ({ shadows: [0, 0, 0], midtones: [0, 0, 0], highlights: [0, 0, 0], preserveLuminosity: true }),
  apply: (v, src, dst) => {
    // masks for the three ranges that add up to 1 over the lightness (ramps of width A at B
    // and 1 − B), so the same shift everywhere is a shift of the whole range
    const A = 0.25
    const B = 1 / 3
    const SCALE = 0.7 / 100
    const s = src.data
    const o = dst.data
    for (let i = 0; i < s.length; i += 4) {
      const r = s[i]! / 255
      const g = s[i + 1]! / 255
      const b = s[i + 2]! / 255
      const l = (Math.max(r, g, b) + Math.min(r, g, b)) / 2
      const ws = unit((l - B) / -A + 0.5) * SCALE
      const wm = unit((l - B) / A + 0.5) * unit((l + B - 1) / -A + 0.5) * SCALE
      const wh = unit((l + B - 1) / A + 0.5) * SCALE
      const out = [r, g, b].map((c, k) =>
        unit(c + v.shadows[k]! * ws + v.midtones[k]! * wm + v.highlights[k]! * wh),
      ) as [number, number, number]
      const [rr, gg, bb] = v.preserveLuminosity ? withLightness(...out, l) : out.map((c) => c * 255)
      o[i] = clamp(rr!)
      o[i + 1] = clamp(gg!)
      o[i + 2] = clamp(bb!)
      o[i + 3] = s[i + 3]!
    }
  },
  dialog: () => import('./ColorBalance.svelte'),
  psd: {
    type: 'color balance',
    read: (a) => {
      const tone = (t: (typeof TONES)[number]): Shift => {
        const x = (a[t] ?? {}) as Record<string, number>
        return AXES.map((axis) => Number(x[axis] ?? 0)) as Shift
      }
      return {
        shadows: tone('shadows'),
        midtones: tone('midtones'),
        highlights: tone('highlights'),
        preserveLuminosity: !!a.preserveLuminosity,
      }
    },
    write: (v) => ({
      type: 'color balance',
      ...Object.fromEntries(TONES.map((t) => [t, Object.fromEntries(AXES.map((axis, k) => [axis, v[t][k]]))])),
      preserveLuminosity: v.preserveLuminosity,
    }),
  },
})
