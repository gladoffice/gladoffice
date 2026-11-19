// SPDX-License-Identifier: Apache-2.0
// Temperature and tint (docs/spec/image-editor.md, More adjustments and filters → Further adjustments): Temperature
// (−100 cooler to 100 warmer) raises red and lowers blue, Tint (−100 greener to 100 more
// magenta) lowers green; a lookup table a channel, so a large picture follows the sliders.
import { clamp } from './maths'
import { defineAdjustment } from './registry'

type V = { temperature: number; tint: number }

/** a channel's table for a gain of `k` (−1 to 1): up to 30 % more or less of it */
const gain = (k: number) => Uint8Array.from({ length: 256 }, (_, v) => clamp(v * (1 + 0.3 * k)))

export default defineAdjustment<V>({
  id: 'temperatureTint',
  name: 'temperatureTint',
  order: 115,
  defaults: () => ({ temperature: 0, tint: 0 }),
  sliders: [
    { key: 'temperature', min: -100, max: 100 },
    { key: 'tint', min: -100, max: 100 },
  ],
  table: (v) => [gain(v.temperature / 100), gain(-v.tint / 100), gain(-v.temperature / 100)],
  dialog: () => import('./Sliders.svelte'),
})
