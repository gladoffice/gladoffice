// SPDX-License-Identifier: Apache-2.0
// Hue/Saturation (docs/spec/image-editor.md, Adjustments): hue −180° to 180°, saturation
// and lightness −100 to 100.
import { hueSaturation } from './maths'
import { defineAdjustment } from './registry'

type V = { hue: number; saturation: number; lightness: number }

export default defineAdjustment<V>({
  id: 'hueSaturation',
  name: 'hueSaturation',
  order: 20,
  defaults: () => ({ hue: 0, saturation: 0, lightness: 0 }),
  sliders: [
    { key: 'hue', min: -180, max: 180, unit: '°' },
    { key: 'saturation', min: -100, max: 100 },
    { key: 'lightness', min: -100, max: 100 },
  ],
  apply: (v, src, dst) => hueSaturation(src, dst, v.hue, v.saturation, v.lightness),
  dialog: () => import('./Sliders.svelte'),
  psd: {
    type: 'hue/saturation',
    read: (a) => {
      const m = (a.master ?? {}) as Partial<V>
      return { hue: m.hue ?? 0, saturation: m.saturation ?? 0, lightness: m.lightness ?? 0 }
    },
    write: (v) => ({ type: 'hue/saturation', master: { ...v } }),
  },
})
