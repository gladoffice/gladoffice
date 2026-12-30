// SPDX-License-Identifier: Apache-2.0
// HSL by colour (docs/spec/image-editor.md, More adjustments and filters → Further adjustments): hue (−180° to 180°),
// saturation and lightness (−100 to 100) for the whole picture (Master) and for each colour
// range (reds, yellows, greens, cyans, blues, magentas: full within 15° of its hue, fading
// out over the next 30°); a pixel takes Master plus its ranges' shares.
// In a PSD it is Photoshop's Hue/Saturation with its colour ranges, whose usual places are ours.
import { HSL_PARTS as PARTS, hslRanges, hueRanges, rangePlace, type HslRanges as V } from './maps'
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
  psd: {
    type: 'hue/saturation',
    takes: (a) => !a.colorize && hueRanges(a) === 'usual',
    read: (a) =>
      Object.fromEntries(
        PARTS.map((p) => {
          const { hue = 0, saturation = 0, lightness = 0 } = (a[p] ?? {}) as Partial<V['master']>
          return [p, { hue, saturation, lightness }]
        }),
      ) as V,
    write: ({ master, ...ranges }) => ({
      type: 'hue/saturation',
      master,
      ...Object.fromEntries(
        PARTS.slice(1).map((p, i) => [
          p,
          { ...rangePlace(i), ...ranges[p as keyof typeof ranges] },
        ]),
      ),
    }),
  },
})
