// SPDX-License-Identifier: Apache-2.0
// Filter › Find edges (docs/spec/image-editor.md, More adjustments and filters → Further
// filters): each channel's Sobel gradient, inverted, so flat areas turn white and edges
// show as dark lines in their colours; alpha unchanged. It has no fields and acts at once.
import { defineFilter } from './def'

export default defineFilter({
  name: 'findEdges',
  defaults: () => ({}),
  fields: [],
  render: () => (src, dst) => {
    const { width, height } = src
    const s = src.data
    const d = dst.data
    const at = (x: number, y: number, c: number) =>
      s[(Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4 + c]!
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const o = (y * width + x) * 4
        for (let c = 0; c < 3; c++) {
          const gx = at(x + 1, y - 1, c) + 2 * at(x + 1, y, c) + at(x + 1, y + 1, c) - at(x - 1, y - 1, c) - 2 * at(x - 1, y, c) - at(x - 1, y + 1, c)
          const gy = at(x - 1, y + 1, c) + 2 * at(x, y + 1, c) + at(x + 1, y + 1, c) - at(x - 1, y - 1, c) - 2 * at(x, y - 1, c) - at(x + 1, y - 1, c)
          d[o + c] = 255 - Math.hypot(gx, gy) / 4
        }
        d[o + 3] = s[o + 3]!
      }
  },
})
