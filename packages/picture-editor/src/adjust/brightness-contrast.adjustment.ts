// SPDX-License-Identifier: Apache-2.0
// Brightness/Contrast (docs/spec/picture-editor.md, Adjustments): two sliders, −100 to 100.
import { brightnessContrast } from './maths'
import { defineAdjustment } from './registry'

type V = { brightness: number; contrast: number }

export default defineAdjustment<V>({
  id: 'brightnessContrast',
  name: 'brightnessContrast',
  order: 10,
  defaults: () => ({ brightness: 0, contrast: 0 }),
  sliders: [
    { key: 'brightness', min: -100, max: 100 },
    { key: 'contrast', min: -100, max: 100 },
  ],
  table: (v) => brightnessContrast(v.brightness, v.contrast),
  dialog: () => import('./Sliders.svelte'),
  psd: {
    type: 'brightness/contrast',
    read: (a) => ({ brightness: Number(a.brightness ?? 0), contrast: Number(a.contrast ?? 0) }),
    write: (v) => ({ type: 'brightness/contrast', brightness: v.brightness, contrast: v.contrast }),
  },
})
