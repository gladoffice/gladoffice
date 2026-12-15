// SPDX-License-Identifier: Apache-2.0
// Hue/Saturation (docs/spec/image-editor.md, Adjustments): hue −180° to 180°, saturation
// and lightness −100 to 100.
import { hueSaturation, type HueSaturation as V } from './maps'
import { defineAdjustment } from './registry'

export default defineAdjustment<V>({
  ...hueSaturation,
  name: 'hueSaturation',
  order: 20,
  sliders: [
    { key: 'hue', min: -180, max: 180, unit: '°' },
    { key: 'saturation', min: -100, max: 100 },
    { key: 'lightness', min: -100, max: 100 },
  ],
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
