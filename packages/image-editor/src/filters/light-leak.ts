// SPDX-License-Identifier: Apache-2.0
// Filter › Light leak (docs/spec/image-editor.md, More adjustments and filters → Light and
// style effects): light that came into the camera at one side of the film. A few soft patches
// lie along that side; the more light, the further its colour goes from red over orange to
// near white, as the film's layers fill up one after the other. Added in linear light.
import { within } from './blur'
import { defineFilter } from './def'
import { chance, encodeLinear, hash, LINEAR } from './light'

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
    const s = src.data
    const d = dst.data
    d.set(s)
    if (!amount) return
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
    // Hue turns the colours round the grey axis
    const turn = (within(values.hue, -180, 180) * Math.PI) / 180
    const c0 = (1 + 2 * Math.cos(turn)) / 3
    const c1 = (1 - Math.cos(turn)) / 3 - Math.sin(turn) / Math.sqrt(3)
    const c2 = (1 - Math.cos(turn)) / 3 + Math.sin(turn) / Math.sqrt(3)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const px = x + 0.5 - width / 2
        const py = y + 0.5 - height / 2
        const inside = Math.max(0, reach - (px * ux + py * uy))
        const side = py * ux - px * uy
        let light = 0
        for (const p of patches) {
          const a = (inside + p.out) / p.deep
          const b = (side - p.at - p.lean * inside) / p.wide
          light += p.light * Math.exp(-a * a * 1.6 - b * b)
        }
        light *= amount
        if (light < 0.004) continue
        const [r, g, b] = FILL.map(([k, power]) => 1 - Math.exp(-k * light ** power)) as [
          number,
          number,
          number,
        ]
        const leak = [c0 * r + c1 * g + c2 * b, c2 * r + c0 * g + c1 * b, c1 * r + c2 * g + c0 * b]
        const i = (y * width + x) * 4
        // half a level of noise, or the slow fall of the light shows as bands
        const noise = hash(x, y, 7) / 2
        for (let c = 0; c < 3; c++) {
          const v = LINEAR[s[i + c]!]!
          d[i + c] = encodeLinear(1 - (1 - v) * (1 - Math.max(0, Math.min(1, leak[c]!)))) + noise
        }
      }
      if (progress && (y & 63) === 63) progress(y / height)
    }
  },
})
