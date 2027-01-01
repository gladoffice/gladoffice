// SPDX-License-Identifier: Apache-2.0
// Channel mixer (docs/spec/image-editor.md, More adjustments and filters → Further adjustments): each output channel
// (red, green, blue) as a mix of the source's red, green and blue (−200 to 200 %) plus a
// constant (−200 to 200 % of white); Monochrome makes every channel the red output's mix.
import {
  channelMixer,
  mix,
  MIXER_OUTPUTS as OUTPUTS,
  type ChannelMixer as V,
  type Mix,
} from './maps'
import { defineAdjustment } from './registry'

const range = { min: -200, max: 200, unit: '%' } as const

export default defineAdjustment<V>({
  ...channelMixer,
  name: 'channelMixer',
  order: 120,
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
