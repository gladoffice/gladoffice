// SPDX-License-Identifier: Apache-2.0
// Temperature and tint (docs/spec/image-editor.md, More adjustments and filters → Further adjustments): Temperature
// (−100 cooler to 100 warmer) raises red and lowers blue, Tint (−100 greener to 100 more
// magenta) lowers green; a lookup table a channel, so a large picture follows the sliders.
// Its dialog's Auto and eyedropper are `src/adjust/auto.ts`'s (Auto adjustments).
import { autoTemperatureTint, neutralTemperatureTint } from './auto'
import { temperatureTintTables } from './maths'
import { defineAdjustment } from './registry'

type V = { temperature: number; tint: number }

export default defineAdjustment<V>({
  id: 'temperatureTint',
  name: 'temperatureTint',
  order: 115,
  defaults: () => ({ temperature: 0, tint: 0 }),
  sliders: [
    { key: 'temperature', min: -100, max: 100 },
    { key: 'tint', min: -100, max: 100 },
  ],
  table: (v) => temperatureTintTables(v.temperature, v.tint),
  dialog: () => import('./Sliders.svelte'),
  auto: (_, src, mask) => autoTemperatureTint(src, mask),
  picks: [{ id: 'neutral', label: 'pickNeutral', set: (_, rgb) => neutralTemperatureTint(rgb) }],
})
