// SPDX-License-Identifier: Apache-2.0
// HSL by colour (docs/spec/image-editor.md, More adjustments and filters → Further adjustments): hue (−180° to 180°),
// saturation and lightness (−100 to 100) for the whole picture (Master) and for each colour
// range (reds, yellows, greens, cyans, blues, magentas: full within 15° of its hue, fading
// out over the next 30°); a pixel takes Master plus its ranges' shares.
import { HSL_PARTS as PARTS, hslRanges, type HslRanges as V } from './maps'
import { defineAdjustment } from './registry'

export default defineAdjustment<V>({
  ...hslRanges,
  name: 'hslRanges',
  order: 25,
  parts: {
    label: 'colorRange',
    options: PARTS,
    sliders: [
      { key: 'hue', min: -180, max: 180, unit: '°' },
      { key: 'saturation', min: -100, max: 100 },
      { key: 'lightness', min: -100, max: 100 },
    ],
  },
  dialog: () => import('./Sliders.svelte'),
})
