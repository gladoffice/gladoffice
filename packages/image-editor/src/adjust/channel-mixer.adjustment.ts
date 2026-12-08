// SPDX-License-Identifier: Apache-2.0
// Channel mixer (docs/spec/image-editor.md, More adjustments and filters → Further adjustments): each output channel
// (red, green, blue) as a mix of the source's red, green and blue (−200 to 200 %) plus a
// constant (−200 to 200 % of white); Monochrome makes every channel the red output's mix.
import { clamp } from './maths'
import { defineAdjustment } from './registry'

type Mix = { red: number; green: number; blue: number; constant: number }
type V = { red: Mix; green: Mix; blue: Mix; monochrome: boolean }
const OUTPUTS = ['red', 'green', 'blue'] as const
const mix = (red: number, green: number, blue: number): Mix => ({ red, green, blue, constant: 0 })
const range = { min: -200, max: 200, unit: '%' } as const

export default defineAdjustment<V>({
  id: 'channelMixer',
  name: 'channelMixer',
  order: 120,
  defaults: () => ({
    red: mix(100, 0, 0),
    green: mix(0, 100, 0),
    blue: mix(0, 0, 100),
    monochrome: false,
  }),
  parts: {
    label: 'outputChannel',
    options: OUTPUTS,
    sliders: [
      { key: 'red', ...range },
      { key: 'green', ...range },
      { key: 'blue', ...range },
      { key: 'constant', ...range },
    ],
  },
  toggles: ['monochrome'],
  apply: (v, src, dst) => {
    const rows = OUTPUTS.map((c) => v[v.monochrome ? 'red' : c])
    const s = src.data
    const o = dst.data
    for (let i = 0; i < s.length; i += 4) {
      const r = s[i]!
      const g = s[i + 1]!
      const b = s[i + 2]!
      for (let c = 0; c < 3; c++) {
        const m = rows[c]!
        o[i + c] = clamp((r * m.red + g * m.green + b * m.blue + 255 * m.constant) / 100)
      }
      o[i + 3] = s[i + 3]!
    }
  },
  dialog: () => import('./Sliders.svelte'),
  psd: {
    type: 'channel mixer',
    read: (a) => {
      const row = (c: string, fallback: Mix): Mix => ({
        ...fallback,
        ...((a[c] ?? {}) as Partial<Mix>),
      })
      return {
        // a monochrome mixer's mix is PSD's grey channel
        red: row(a.monochrome && a.gray ? 'gray' : 'red', mix(100, 0, 0)),
        green: row('green', mix(0, 100, 0)),
        blue: row('blue', mix(0, 0, 100)),
        monochrome: !!a.monochrome,
      }
    },
    write: (v) => ({
      type: 'channel mixer',
      monochrome: v.monochrome,
      red: v.red,
      green: v.green,
      blue: v.blue,
      gray: v.red,
    }),
  },
})
