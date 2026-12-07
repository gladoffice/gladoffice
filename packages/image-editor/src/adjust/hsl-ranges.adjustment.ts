// SPDX-License-Identifier: Apache-2.0
// HSL by colour (docs/spec/image-editor.md, More adjustments and filters → Further adjustments): hue (−180° to 180°),
// saturation and lightness (−100 to 100) for the whole picture (Master) and for each colour
// range (reds, yellows, greens, cyans, blues, magentas: full within 15° of its hue, fading
// out over the next 30°); a pixel takes Master plus its ranges' shares.
import { hslShift } from './maths'
import { defineAdjustment } from './registry'

type Shift = { hue: number; saturation: number; lightness: number }
const PARTS = ['master', 'reds', 'yellows', 'greens', 'cyans', 'blues', 'magentas'] as const
type Part = (typeof PARTS)[number]
type V = Record<Part, Shift>
const none = (): Shift => ({ hue: 0, saturation: 0, lightness: 0 })

/** how much of the range centred on `centre` degrees a hue `h` (degrees) is */
function share(h: number, centre: number): number {
  const d = Math.abs(((h - centre + 540) % 360) - 180)
  return d <= 15 ? 1 : d >= 45 ? 0 : (45 - d) / 30
}

export default defineAdjustment<V>({
  id: 'hslRanges',
  name: 'hslRanges',
  order: 25,
  defaults: () => Object.fromEntries(PARTS.map((p) => [p, none()])) as V,
  parts: {
    label: 'colorRange',
    options: PARTS,
    sliders: [
      { key: 'hue', min: -180, max: 180, unit: '°' },
      { key: 'saturation', min: -100, max: 100 },
      { key: 'lightness', min: -100, max: 100 },
    ],
  },
  apply: (v, src, dst) => {
    const ranges = PARTS.slice(1).map((p, i) => ({ shift: v[p], centre: i * 60 }))
    const used = ranges.filter((r) => r.shift.hue || r.shift.saturation || r.shift.lightness)
    hslShift(src, dst, (h, out) => {
      out.hue = v.master.hue
      out.saturation = v.master.saturation
      out.lightness = v.master.lightness
      // a grey has no hue: Master only
      if (Number.isNaN(h)) return
      for (const { shift, centre } of used) {
        const k = share(h, centre)
        if (!k) continue
        out.hue += shift.hue * k
        out.saturation += shift.saturation * k
        out.lightness += shift.lightness * k
      }
    })
  },
  dialog: () => import('./Sliders.svelte'),
})
