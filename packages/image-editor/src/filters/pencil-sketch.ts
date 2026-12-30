// SPDX-License-Identifier: Apache-2.0
// Filter › Pencil sketch (docs/spec/image-editor.md, More adjustments and filters → Light and
// style effects): lines where the picture is darker than what is round it, and the dark parts
// shaded with slanting strokes on white paper, in grey or in the picture's colours.
import { luma } from '../adjust/maths'
import { blurValues, within } from './blur'
import { defineFilter, type FilterValues } from './def'
import { smoothNoise } from './light'

export default defineFilter({
  name: 'pencilSketch',
  defaults: () => ({ radius: 6, amount: 60, shading: 40, monochromatic: true as boolean }),
  fields: [
    { key: 'radius', kind: 'range', min: 1, max: 50, px: true },
    { key: 'amount', kind: 'range', min: 0, max: 100, unit: '%' },
    { key: 'shading', kind: 'range', min: 0, max: 100, unit: '%' },
    { key: 'monochromatic', kind: 'check' },
  ],
  framed: () => true,
  render: (values) => (src, dst, progress) => {
    const dark = 0.5 + (within(values.amount, 0, 100) / 100) * 5
    const shading = within(values.shading, 0, 100) / 100
    // the strokes are drawn in the full picture's pixels (filter.ts tells a reduced copy's scale)
    const scale = within((values as FilterValues).scale ?? 1, 0.001, 1)
    const { width, height } = src
    const s = src.data
    const d = dst.data
    const grey = new Float32Array(width * height)
    for (let p = 0, i = 0; p < grey.length; p++, i += 4)
      grey[p] = luma(s[i]!, s[i + 1]!, s[i + 2]!) / 255
    const round = grey.slice()
    blurValues(round, width, height, within(values.radius, 0.3, 50))
    progress?.(0.4)
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        const p = y * width + x
        // how much darker than round it, the way a soft pencil takes: nothing where it is even
        const line = Math.min(1, (grey[p]! + 0.02) / (round[p]! + 0.02)) ** dark
        // strokes 1.5 px wide and about 25 long at 45°, two layers of them in the darkest parts
        const u = (x + y) / scale / 35
        const v = (x - y) / scale / 2.1
        const w = 1 - grey[p]!
        const one = 0.5 + smoothNoise(u, v, 1) / 2
        const two = 0.5 + smoothNoise((x - y / 3) / scale / 25, (x / 3 + y) / scale / 2, 2) / 2
        const shade = w ** 1.5 * (0.45 + one) + Math.max(0, w - 0.5) * two
        const paper = line * (1 - shading * Math.min(1, shade))
        const i = p * 4
        for (let c = 0; c < 3; c++)
          d[i + c] = values.monochromatic
            ? 255 - (1 - paper) * 225
            : (255 - (255 - s[i + c]!) * 0.7) * paper
        d[i + 3] = s[i + 3]!
      }
      if (progress && (y & 63) === 63) progress(0.4 + (0.6 * y) / height)
    }
  },
})
