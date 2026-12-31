// SPDX-License-Identifier: Apache-2.0
// Filter › Flare (docs/spec/image-editor.md, More adjustments and filters → Flare and rainbow):
// a bright light at a place of the picture as a lens shows it: its glow, fine rays, a long
// streak, a ring, and the discs its reflections make on the line through the picture's middle.
// Added in linear light. Every length is a share of the picture's longer side, so a reduced
// preview shows what OK applies.
import { within } from './blur'
import { defineFilter } from './def'
import { addLight, turnHue } from './light'

/** the reflections: how far along the line from the light through the middle (1), radius, light, colour */
const DISCS = [
  [0.45, 0.05, 0.2, [1, 0.7, 0.35]],
  [0.7, 0.025, 0.3, [0.5, 0.9, 0.6]],
  [1.25, 0.08, 0.12, [0.45, 0.65, 1]],
  [1.5, 0.035, 0.26, [1, 0.55, 0.3]],
  [1.85, 0.14, 0.1, [0.4, 0.85, 0.75]],
  [2.2, 0.06, 0.16, [0.75, 0.5, 1]],
] as const

export default defineFilter({
  name: 'flare',
  defaults: () => ({ amount: 80, placeX: 25, placeY: 25, size: 40, angle: 0, hue: 0 }),
  fields: [
    { key: 'amount', kind: 'range', min: 0, max: 100, unit: '%' },
    { key: 'placeX', kind: 'range', min: -50, max: 150, step: 0.1, unit: '%' },
    { key: 'placeY', kind: 'range', min: -50, max: 150, step: 0.1, unit: '%' },
    { key: 'size', kind: 'range', min: 5, max: 100, unit: '%' },
    { key: 'angle', kind: 'range', min: -180, max: 180, unit: '°' },
    { key: 'hue', kind: 'range', min: -180, max: 180, unit: '°' },
  ],
  place: { turn: 0, reach: 0.5 },
  framed: () => true,
  render: (values) => (src, dst, progress) => {
    const amount = within(values.amount, 0, 100) / 100
    const { width, height } = src
    const long = Math.max(width, height)
    const px = (within(values.placeX, -50, 150) / 100) * width
    const py = (within(values.placeY, -50, 150) / 100) * height
    const glow = (within(values.size, 5, 100) / 100) * long
    const angle = (within(values.angle, -180, 180) * Math.PI) / 180
    const [ux, uy] = [Math.cos(angle), -Math.sin(angle)]
    const paint = turnHue(within(values.hue, -180, 180))
    const discs = DISCS.map(([along, radius, light, colour]) => ({
      x: px + (width / 2 - px) * along,
      y: py + (height / 2 - py) * along,
      r: radius * (0.4 + glow / long) * long,
      light,
      colour,
    }))
    const sum = [0, 0, 0]
    addLight(src, dst, progress, (x, y, out) => {
      const dx = x - px
      const dy = y - py
      const r = Math.hypot(dx, dy) / glow
      const across = Math.abs(dx * uy - dy * ux) / glow
      // near the light everything is white; further out the glow is warm, the streak cold
      // (each part is worked out only where it shows: a photo has millions of pixels)
      let white = 0
      let warm = 0.3 * Math.exp(-r * 3.2)
      if (r < 1.2) {
        white = 1.8 * Math.exp(-r * r * 90) + 0.5 * Math.exp(-r * 9)
        const rays = Math.abs(Math.cos(3 * (Math.atan2(dy, dx) + angle))) ** 80
        warm += 0.35 * rays * Math.exp(-r * 6)
      }
      const along = Math.abs(dx * ux + dy * uy) / glow
      const cold = across < 0.12 ? 0.7 * Math.exp(-along * 2.4 - across * 70) : 0
      sum[0] = white + warm + cold * 0.45
      sum[1] = white + warm * 0.72 + cold * 0.7
      sum[2] = white + warm * 0.42 + cold
      // the ring, red outside
      if (r > 0.6 && r < 0.9)
        for (let c = 0; c < 3; c++)
          sum[c]! += 0.09 * Math.exp(-(((r - 0.74 + c * 0.035) / 0.03) ** 2))
      for (const d of discs) {
        const near = Math.hypot(x - d.x, y - d.y) / d.r
        if (near >= 1) continue
        // an even disc with a brighter rim and a soft edge
        const v = d.light * (0.45 + 0.55 * near ** 6) * Math.min(1, (1 - near) * 12)
        for (let c = 0; c < 3; c++) sum[c]! += v * d.colour[c]!
      }
      paint(sum, amount, out)
    })
  },
})
