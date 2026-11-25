// SPDX-License-Identifier: Apache-2.0
// Filter › Median (docs/spec/image-editor.md, More adjustments and filters → Further filters):
// each channel of a pixel the median of that channel in the square of `radius` px round it
// (a sliding histogram, so the cost grows with the radius, not its square); alpha unchanged.
import { within } from './blur'
import { defineFilter } from './def'

export default defineFilter({
  name: 'median',
  defaults: () => ({ radius: 2 }),
  fields: [{ key: 'radius', kind: 'range', min: 1, max: 50, px: true }],
  render: (values) => (src, dst, progress) => {
    const r = Math.max(1, Math.round(within(values.radius, 1, 50)))
    const { width, height } = src
    const s = src.data
    const d = dst.data
    const hist = new Uint32Array(256)
    for (let c = 0; c < 3; c++)
      for (let y = 0; y < height; y++) {
        progress?.((c * height + y) / (3 * height))
        hist.fill(0)
        const y0 = Math.max(0, y - r)
        const y1 = Math.min(height - 1, y + r)
        const add = (x: number, by: number) => {
          for (let yy = y0; yy <= y1; yy++) hist[s[(yy * width + x) * 4 + c]!] += by
        }
        for (let x = 0; x <= Math.min(width - 1, r); x++) add(x, 1)
        for (let x = 0; x < width; x++) {
          if (x > 0) {
            if (x - r - 1 >= 0) add(x - r - 1, -1)
            if (x + r < width) add(x + r, 1)
          }
          const count = (Math.min(width - 1, x + r) - Math.max(0, x - r) + 1) * (y1 - y0 + 1)
          let seen = 0
          let v = 0
          while ((seen += hist[v]!) * 2 < count) v++
          d[(y * width + x) * 4 + c] = v
        }
      }
    for (let i = 3; i < s.length; i += 4) d[i] = s[i]!
  },
})
