// SPDX-License-Identifier: Apache-2.0
// Filter › Pixelate (docs/spec/image-editor.md, More adjustments and filters): square cells
// from the picture's top-left corner, each the average of its pixels (colours weighted by
// alpha).
import { within } from './blur'
import { defineFilter } from './def'

export default defineFilter({
  name: 'pixelate',
  defaults: () => ({ cellSize: 10 }),
  fields: [{ key: 'cellSize', kind: 'range', min: 2, max: 200, px: true }],
  grid: (values) => Math.round(within(values.cellSize, 2, 200)),
  render: (values) => (src, dst) => {
    const cell = Math.round(within(values.cellSize, 2, 200))
    const { width, height } = src
    const s = src.data
    const d = dst.data
    for (let y0 = 0; y0 < height; y0 += cell)
      for (let x0 = 0; x0 < width; x0 += cell) {
        const y1 = Math.min(height, y0 + cell)
        const x1 = Math.min(width, x0 + cell)
        let r = 0
        let g = 0
        let b = 0
        let a = 0
        for (let y = y0; y < y1; y++)
          for (let x = x0; x < x1; x++) {
            const i = (y * width + x) * 4
            const w = s[i + 3]!
            r += w * s[i]!
            g += w * s[i + 1]!
            b += w * s[i + 2]!
            a += w
          }
        const rgba = a > 0 ? [r / a, g / a, b / a, a / ((y1 - y0) * (x1 - x0))] : [0, 0, 0, 0]
        for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) d.set(rgba, (y * width + x) * 4)
      }
  },
})
