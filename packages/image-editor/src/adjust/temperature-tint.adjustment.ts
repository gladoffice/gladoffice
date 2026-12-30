// SPDX-License-Identifier: Apache-2.0
// Temperature and tint (docs/spec/image-editor.md, More adjustments and filters → Further adjustments): Temperature
// (−100 cooler to 100 warmer) raises red and lowers blue, Tint (−100 greener to 100 more
// magenta) lowers green; a lookup table a channel, so a large picture follows the sliders.
// In a PSD it is a Levels layer, the same straight line a channel, to within a level.
// Its dialog's Auto and eyedropper are `src/adjust/auto.ts`'s (Auto adjustments).
import { autoTemperatureTint, neutralTemperatureTint } from './auto'
import levels from './levels.adjustment'
import { temperatureTint, type TemperatureTint as V } from './maps'
import { neutralLevel, temperatureTintGains } from './maths'
import { defineAdjustment } from './registry'

export default defineAdjustment<V>({
  ...temperatureTint,
  name: 'temperatureTint',
  order: 115,
  sliders: [
    { key: 'temperature', min: -100, max: 100 },
    { key: 'tint', min: -100, max: 100 },
  ],
  dialog: () => import('./Sliders.svelte'),
  psd: {
    type: 'levels',
    write: (v) => {
      const each = temperatureTintGains(v.temperature, v.tint).map((k) => ({
        ...neutralLevel(),
        // more of a channel: its white point comes down; less: its output does
        ...(k > 1 ? { white: Math.round(255 / k) } : { high: Math.round(255 * k) }),
      }))
      return levels.psd!.write({ channels: [neutralLevel(), ...each] })
    },
  },
  auto: (_, src, mask) => autoTemperatureTint(src, mask),
  picks: [{ id: 'neutral', label: 'pickNeutral', set: (_, rgb) => neutralTemperatureTint(rgb) }],
})
