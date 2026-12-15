// SPDX-License-Identifier: Apache-2.0
// Brightness/Contrast (docs/spec/image-editor.md, Adjustments): two sliders, −100 to 100.
import { brightnessContrast, type BrightnessContrast as V } from './maps'
import { defineAdjustment } from './registry'

export default defineAdjustment<V>({
  ...brightnessContrast,
  name: 'brightnessContrast',
  order: 10,
  sliders: [
    { key: 'brightness', min: -100, max: 100 },
    { key: 'contrast', min: -100, max: 100 },
  ],
  dialog: () => import('./Sliders.svelte'),
  psd: {
    type: 'brightness/contrast',
    read: (a) => ({ brightness: Number(a.brightness ?? 0), contrast: Number(a.contrast ?? 0) }),
    write: (v) => ({ type: 'brightness/contrast', brightness: v.brightness, contrast: v.contrast }),
  },
})
