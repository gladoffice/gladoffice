// SPDX-License-Identifier: Apache-2.0
// Selective colour (docs/spec/image-editor.md, More adjustments and filters → Further adjustments): for each colour range
// (reds … magentas, whites, neutrals, blacks) the cyan, magenta, yellow and black inks
// (−100 to 100 %) changed in the pixels of that range, weighted by how much of the range a
// pixel is; Relative changes the ink by that share of what is there, Absolute adds it.
import { INK_RANGES as RANGES, selectiveColor, type SelectiveColor as V } from './maps'
import { defineAdjustment } from './registry'

export default defineAdjustment<V>({
  ...selectiveColor,
  name: 'selectiveColor',
  order: 130,
  parts: {
    label: 'colorRange',
    options: RANGES,
    sliders: [
      { key: 'cyan', min: -100, max: 100, unit: '%' },
      { key: 'magenta', min: -100, max: 100, unit: '%' },
      { key: 'yellow', min: -100, max: 100, unit: '%' },
      { key: 'black', min: -100, max: 100, unit: '%' },
    ],
  },
  toggles: ['absolute'],
  dialog: () => import('./Sliders.svelte'),
  psd: {
    type: 'selective color',
    read: (a) => {
      const out = { absolute: a.mode === 'absolute' } as V
      for (const range of RANGES) {
        const c = (a[range] ?? {}) as Partial<Record<'c' | 'm' | 'y' | 'k', number>>
        out[range] = { cyan: c.c ?? 0, magenta: c.m ?? 0, yellow: c.y ?? 0, black: c.k ?? 0 }
      }
      return out
    },
    write: (v) => ({
      type: 'selective color',
      mode: v.absolute ? 'absolute' : 'relative',
      ...Object.fromEntries(
        RANGES.map((r) => [r, { c: v[r].cyan, m: v[r].magenta, y: v[r].yellow, k: v[r].black }]),
      ),
    }),
  },
})
