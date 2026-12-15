// SPDX-License-Identifier: Apache-2.0
// Black and white (docs/spec/image-editor.md, More adjustments): a grey from six colour
// sliders (reds, yellows, greens, cyans, blues, magentas: how light each colour turns, −200 to
// 300 %), and Tint, which colours the greys (black and white stay, the middle grey takes the
// tint colour). Alpha unchanged.
import { blackAndWhite, type BlackAndWhite as V } from './maps'
import { hexRgb, rgbHex } from './maths'
import { defineAdjustment } from './registry'

type PsdColor = { r?: number; g?: number; b?: number }

export default defineAdjustment<V>({
  ...blackAndWhite,
  name: 'blackAndWhite',
  order: 80,
  dialog: () => import('./BlackWhite.svelte'),
  psd: {
    type: 'black & white',
    read: (a) => {
      const n = (key: string, fallback: number) => Number(a[key] ?? fallback)
      const tint = a.tintColor as PsdColor | undefined
      return {
        reds: n('reds', 40),
        yellows: n('yellows', 60),
        greens: n('greens', 40),
        cyans: n('cyans', 60),
        blues: n('blues', 20),
        magentas: n('magentas', 80),
        tint: !!a.useTint,
        tintColor:
          tint && tint.r !== undefined ? rgbHex([tint.r, tint.g ?? 0, tint.b ?? 0]) : '#e1d3b3',
      }
    },
    write: (v) => {
      const [r, g, b] = hexRgb(v.tintColor)
      const { reds, yellows, greens, cyans, blues, magentas } = v
      return {
        type: 'black & white',
        reds,
        yellows,
        greens,
        cyans,
        blues,
        magentas,
        useTint: v.tint,
        tintColor: { r, g, b },
      }
    },
  },
})
