// SPDX-License-Identifier: Apache-2.0
// Selective colour (docs/spec/image-editor.md, More adjustments and filters → Further adjustments): for each colour range
// (reds … magentas, whites, neutrals, blacks) the cyan, magenta, yellow and black inks
// (−100 to 100 %) changed in the pixels of that range, weighted by how much of the range a
// pixel is; Relative changes the ink by that share of what is there, Absolute adds it.
import { clamp } from './maths'
import { defineAdjustment } from './registry'

type Inks = { cyan: number; magenta: number; yellow: number; black: number }
const RANGES = [
  'reds',
  'yellows',
  'greens',
  'cyans',
  'blues',
  'magentas',
  'whites',
  'neutrals',
  'blacks',
] as const
type Range = (typeof RANGES)[number]
type V = Record<Range, Inks> & { absolute: boolean }
const none = (): Inks => ({ cyan: 0, magenta: 0, yellow: 0, black: 0 })

/** how much of each range a colour (channels 0–1) is, 0–1 */
function weights(r: number, g: number, b: number): Record<Range, number> {
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const mid = r + g + b - max - min
  return {
    reds: r === max && r > mid ? max - mid : 0,
    yellows: b === min && b < mid ? mid - min : 0,
    greens: g === max && g > mid ? max - mid : 0,
    cyans: r === min && r < mid ? mid - min : 0,
    blues: b === max && b > mid ? max - mid : 0,
    magentas: g === min && g < mid ? mid - min : 0,
    whites: min > 0.5 ? (min - 0.5) * 2 : 0,
    blacks: max < 0.5 ? (0.5 - max) * 2 : 0,
    neutrals: max > 0 && min < 1 ? Math.max(0, 1 - (Math.abs(max - 0.5) + Math.abs(min - 0.5))) : 0,
  }
}

export default defineAdjustment<V>({
  id: 'selectiveColor',
  name: 'selectiveColor',
  order: 130,
  defaults: () => ({
    ...(Object.fromEntries(RANGES.map((r) => [r, none()])) as Record<Range, Inks>),
    absolute: false,
  }),
  parts: {
    label: 'colorRange',
    options: RANGES,
    sliders: [
      { key: 'cyan', min: -100, max: 100, unit: '%' },
      { key: 'magenta', min: -100, max: 100, unit: '%' },
      { key: 'yellow', min: -100, max: 100, unit: '%' },
      { key: 'black', min: -100, max: 100, unit: '%' },
    ],
  },
  toggles: ['absolute'],
  apply: (v, src, dst) => {
    const used = RANGES.filter((range) => Object.values(v[range]).some((n) => n))
    const s = src.data
    const o = dst.data
    for (let i = 0; i < s.length; i += 4) {
      const rgb = [s[i]! / 255, s[i + 1]! / 255, s[i + 2]! / 255]
      const w = weights(rgb[0]!, rgb[1]!, rgb[2]!)
      // the inks: cyan of red, magenta of green, yellow of blue
      const ink = rgb.map((c) => 1 - c)
      const change = [0, 0, 0]
      for (const range of used) {
        const k = w[range]
        if (!k) continue
        const { cyan, magenta, yellow, black } = v[range]
        ;[cyan, magenta, yellow].forEach((a, c) => {
          const add = (a + black) / 100
          change[c]! += k * add * (v.absolute ? 1 : ink[c]!)
        })
      }
      for (let c = 0; c < 3; c++)
        o[i + c] = clamp((1 - Math.min(1, Math.max(0, ink[c]! + change[c]!))) * 255)
      o[i + 3] = s[i + 3]!
    }
  },
  dialog: () => import('./Sliders.svelte'),
  psd: {
    type: 'selective color',
    read: (a) => {
      const out = { absolute: a.mode === 'absolute' } as V
      for (const range of RANGES) {
        const c = (a[range] ?? {}) as Partial<Record<'c' | 'm' | 'y' | 'k', number>>
        out[range] = { cyan: c.c ?? 0, magenta: c.m ?? 0, yellow: c.y ?? 0, black: c.k ?? 0 }
      }
      return out
    },
    write: (v) => ({
      type: 'selective color',
      mode: v.absolute ? 'absolute' : 'relative',
      ...Object.fromEntries(
        RANGES.map((r) => [r, { c: v[r].cyan, m: v[r].magenta, y: v[r].yellow, k: v[r].black }]),
      ),
    }),
  },
})
