// SPDX-License-Identifier: Apache-2.0
// Filter › Light leak (docs/spec/image-editor.md, More adjustments and filters → Light and
// style effects): light that came into the camera at one side of the film. A few soft patches
// lie along that side; the more light, the further its colour goes from red over orange to
// near white, as the film's layers fill up one after the other. Added in linear light.
import { within } from './blur'
import { defineFilter } from './def'
import { addLight, chance, turnHue } from './light'

/** how fast red, green and blue fill up, and the power of the light each needs */
const FILL = [
  [2.6, 1.1],
  [1.5, 2.1],
  [0.7, 3.4],
] as const

export default defineFilter({
  name: 'lightLeak',
  defaults: () => ({ amount: 70, size: 50, angle: 0, hue: 0, variation: 1 }),
  fields: [
    { key: 'amount', kind: 'range', min: 0, max: 100, unit: '%' },
    { key: 'size', kind: 'range', min: 5, max: 100, unit: '%' },
    { key: 'angle', kind: 'range', min: -180, max: 180, unit: '°' },
    { key: 'hue', kind: 'range', min: -180, max: 180, unit: '°' },
    { key: 'variation', kind: 'range', min: 1, max: 20 },
  ],
  framed: () => true,
  render: (values) => (src, dst, progress) => {
    const amount = within(values.amount, 0, 100) / 100
    const { width, height } = src
    if (!amount) return void dst.data.set(src.data)
    const size = within(values.size, 5, 100) / 100
    const angle = (within(values.angle, -180, 180) * Math.PI) / 180
    const next = chance(within(values.variation, 1, 20))
    // the side the light comes from, from the picture's centre: `ux`, `uy` towards it
    const [ux, uy] = [Math.cos(angle), -Math.sin(angle)]
    const reach = Math.min(width / 2 / Math.abs(ux), height / 2 / Math.abs(uy))
    const along = (Math.abs(uy) * width + Math.abs(ux) * height) / 2
    const patches = Array.from({ length: 5 }, (_, i) => ({
      // the last two are narrow streaks that reach further in
      at: (next() * 2 - 1) * along * 0.7,
      out: next() * 0.15 * reach,
      deep: reach * size * (i < 3 ? 0.5 + next() * 0.7 : 0.9 + next() * 0.8),
      wide: along * size * (i < 3 ? 0.5 + next() * 0.9 : 0.08 + next() * 0.12),
      light: i < 3 ? 0.7 + next() * 0.6 : 0.25 + next() * 0.35,
      lean: (next() - 0.5) * 0.7,
    }))
    const paint = turnHue(within(values.hue, -180, 180))
    addLight(src, dst, progress, (x, y, out) => {
      const px = x - width / 2
      const py = y - height / 2
      const inside = Math.max(0, reach - (px * ux + py * uy))
      const side = py * ux - px * uy
      let light = 0
      for (const p of patches) {
        const a = (inside + p.out) / p.deep
        const b = (side - p.at - p.lean * inside) / p.wide
        light += p.light * Math.exp(-a * a * 1.6 - b * b)
      }
      light *= amount
      if (light < 0.004) return
      paint(
        FILL.map(([k, power]) => 1 - Math.exp(-k * light ** power)),
        1,
        out,
      )
    })
  },
})
