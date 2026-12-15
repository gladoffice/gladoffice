// SPDX-License-Identifier: Apache-2.0
// Colour balance (docs/spec/image-editor.md, More adjustments): Cyan–Red, Magenta–Green and
// Yellow–Blue (−100 to 100) for the shadows, the midtones and the highlights, each weighted by
// the pixel's lightness; Preserve luminosity keeps each pixel's HSL lightness.
import { colorBalance, type ColorBalance as V, type Shift } from './maps'
import { defineAdjustment } from './registry'

const TONES = ['shadows', 'midtones', 'highlights'] as const
const AXES = ['cyanRed', 'magentaGreen', 'yellowBlue'] as const
export default defineAdjustment<V>({
  ...colorBalance,
  name: 'colorBalance',
  order: 70,
  dialog: () => import('./ColorBalance.svelte'),
  psd: {
    type: 'color balance',
    read: (a) => {
      const tone = (t: (typeof TONES)[number]): Shift => {
        const x = (a[t] ?? {}) as Record<string, number>
        return AXES.map((axis) => Number(x[axis] ?? 0)) as Shift
      }
      return {
        shadows: tone('shadows'),
        midtones: tone('midtones'),
        highlights: tone('highlights'),
        preserveLuminosity: !!a.preserveLuminosity,
      }
    },
    write: (v) => ({
      type: 'color balance',
      ...Object.fromEntries(
        TONES.map((t) => [t, Object.fromEntries(AXES.map((axis, k) => [axis, v[t][k]]))]),
      ),
      preserveLuminosity: v.preserveLuminosity,
    }),
  },
})
