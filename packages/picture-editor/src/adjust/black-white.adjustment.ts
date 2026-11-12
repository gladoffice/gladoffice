// SPDX-License-Identifier: Apache-2.0
// Black and white (docs/spec/picture-editor.md, More adjustments): a grey from six colour
// sliders (reds, yellows, greens, cyans, blues, magentas: how light each colour turns, −200 to
// 300 %), and Tint, which colours the greys (black and white stay, the middle grey takes the
// tint colour). Alpha unchanged.
import { clamp, hexRgb, rgbHex } from './maths'
import { defineAdjustment } from './registry'

type V = {
  reds: number
  yellows: number
  greens: number
  cyans: number
  blues: number
  magentas: number
  tint: boolean
  tintColor: string
}

type PsdColor = { r?: number; g?: number; b?: number }

/** the primary (by the largest channel) and the secondary (the two largest) of each order */
const PRIMARY = ['reds', 'greens', 'blues'] as const
const SECONDARY: Record<string, keyof V> = { '01': 'yellows', '12': 'cyans', '02': 'magentas' }

export default defineAdjustment<V>({
  id: 'blackAndWhite',
  name: 'blackAndWhite',
  order: 80,
  defaults: () => ({
    reds: 40,
    yellows: 60,
    greens: 40,
    cyans: 60,
    blues: 20,
    magentas: 80,
    tint: false,
    tintColor: '#e1d3b3',
  }),
  apply: (v, src, dst) => {
    const tint = hexRgb(v.tintColor)
    const s = src.data
    const o = dst.data
    for (let i = 0; i < s.length; i += 4) {
      const c = [s[i]!, s[i + 1]!, s[i + 2]!]
      // the channels largest first (ties keep red, green, blue order)
      const order = [0, 1, 2].sort((a, b) => c[b]! - c[a]! || a - b)
      const [hi, mid, lo] = order as [number, number, number]
      const secondary = SECONDARY[[hi, mid].sort().join('')]!
      const grey = clamp(
        c[lo]! + ((c[hi]! - c[mid]!) * (v[PRIMARY[hi]!] as number)) / 100 + ((c[mid]! - c[lo]!) * (v[secondary] as number)) / 100,
      )
      for (let k = 0; k < 3; k++)
        o[i + k] = !v.tint
          ? grey
          : grey <= 128
            ? clamp((tint[k]! * grey) / 128)
            : clamp(tint[k]! + ((255 - tint[k]!) * (grey - 128)) / 127)
      o[i + 3] = s[i + 3]!
    }
  },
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
        tintColor: tint && tint.r !== undefined ? rgbHex([tint.r, tint.g ?? 0, tint.b ?? 0]) : '#e1d3b3',
      }
    },
    write: (v) => {
      const [r, g, b] = hexRgb(v.tintColor)
      const { reds, yellows, greens, cyans, blues, magentas } = v
      return { type: 'black & white', reds, yellows, greens, cyans, blues, magentas, useTint: v.tint, tintColor: { r, g, b } }
    },
  },
})
