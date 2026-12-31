// SPDX-License-Identifier: Apache-2.0
// Photo filter (docs/spec/image-editor.md, More adjustments and filters → Further adjustments): the colours seen through a
// coloured filter: each channel multiplied by the filter's, mixed in by Density (0–100 %);
// Preserve luminosity keeps each pixel's luma.
import { photoFilter, type PhotoFilter as V } from './maps'
import { hexRgb } from './maths'
import { defineAdjustment } from './registry'

const toHex = (c: Record<string, number> | undefined) =>
  c && 'r' in c
    ? `#${[c.r!, c.g!, c.b!].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`
    : '#ec8a00'

export default defineAdjustment<V>({
  ...photoFilter,
  name: 'photoFilter',
  order: 110,
  sliders: [{ key: 'density', min: 0, max: 100, unit: '%' }],
  colors: [{ key: 'color', label: 'filterColor' }],
  toggles: ['preserveLuminosity'],
  dialog: () => import('./Sliders.svelte'),
  psd: {
    type: 'photo filter',
    read: (a) => ({
      color: toHex(a.color as Record<string, number> | undefined),
      density: Number(a.density ?? 25),
      preserveLuminosity: a.preserveLuminosity !== false,
    }),
    write: (v) => {
      const [r, g, b] = hexRgb(v.color)
      return {
        type: 'photo filter',
        color: { r, g, b },
        density: v.density,
        preserveLuminosity: v.preserveLuminosity,
      }
    },
  },
})
