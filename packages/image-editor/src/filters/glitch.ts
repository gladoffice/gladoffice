// SPDX-License-Identifier: Apache-2.0
// Filter › Glitch (docs/spec/image-editor.md, More adjustments and filters → Light and style
// effects): a broken video signal. Some bands of rows slip sideways, round the edge, and red
// and blue part from green, further in the bands that slipped. The alpha moves with green, and
// a transparent place has no red or blue to give.
import { within } from './blur'
import { defineFilter } from './def'
import { chance } from './light'

export default defineFilter({
  name: 'glitch',
  defaults: () => ({ amount: 50, variation: 1 }),
  fields: [
    { key: 'amount', kind: 'range', min: 0, max: 100, unit: '%' },
    { key: 'variation', kind: 'range', min: 1, max: 20 },
  ],
  framed: () => true,
  render: (values) => (src, dst) => {
    const amount = within(values.amount, 0, 100) / 100
    const { width, height } = src
    const s = src.data
    const d = dst.data
    if (!amount) return void d.set(s)
    const next = chance(within(values.variation, 1, 20))
    const split = amount * 0.012
    // the breaks come in two or three clusters, not evenly over the picture
    const clusters = Array.from({ length: 3 }, () => next())
    for (let top = 0; top < 1;) {
      const near = Math.min(...clusters.map((c) => Math.abs(c - top)))
      const torn = near < 0.12
      const deep = torn ? 0.004 + next() ** 2 * 0.05 : 0.03 + next() * 0.12
      const slips = torn && next() < 0.35 + amount * 0.5
      const slip = slips ? (next() - 0.5) * 2 * amount * 0.22 : 0
      const parts = split * (slips ? 1.5 + next() * 3 : 1)
      const base = Math.round(slip * width) + width
      const apart = Math.round(parts * width)
      const to = Math.min(height, Math.round((top + deep) * height))
      for (let y = Math.round(top * height); y < to; y++)
        for (let x = 0; x < width; x++) {
          const i = (y * width + x) * 4
          const at = (x + base) % width
          const green = (y * width + at) * 4
          const red = (y * width + Math.min(width - 1, at + apart)) * 4
          const blue = (y * width + Math.max(0, at - apart)) * 4
          d[i] = s[green]! + ((s[red]! - s[green]!) * s[red + 3]!) / 255
          d[i + 1] = s[green + 1]!
          d[i + 2] = s[green + 2]! + ((s[blue + 2]! - s[green + 2]!) * s[blue + 3]!) / 255
          d[i + 3] = s[green + 3]!
        }
      top += deep
    }
  },
})
