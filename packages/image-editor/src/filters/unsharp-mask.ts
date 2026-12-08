// SPDX-License-Identifier: Apache-2.0
// Filter › Unsharp mask (docs/spec/image-editor.md, More adjustments and filters): adds the
// difference from a Gaussian blur of the radius, times the amount, where that difference
// reaches the threshold; alpha unchanged.
import { blank } from '../pixels'
import { gaussian, within } from './blur'
import { defineFilter } from './def'

export default defineFilter({
  name: 'unsharpMask',
  defaults: () => ({ amount: 100, radius: 1, threshold: 0 }),
  fields: [
    { key: 'amount', kind: 'range', min: 1, max: 500, unit: '%' },
    { key: 'radius', kind: 'range', min: 0.1, max: 250, step: 0.1, px: true },
    { key: 'threshold', kind: 'range', min: 0, max: 255 },
  ],
  render: (values) => (src, dst, progress) => {
    const amount = within(values.amount, 1, 500) / 100
    const threshold = within(values.threshold, 0, 255)
    const blurred = blank(src.width, src.height)
    gaussian(src, blurred, within(values.radius, 0.1, 250), progress)
    const s = src.data
    const b = blurred.data
    const d = dst.data
    for (let i = 0; i < s.length; i += 4) {
      for (let c = i; c < i + 3; c++) {
        const diff = s[c]! - b[c]!
        d[c] = diff !== 0 && Math.abs(diff) >= threshold ? s[c]! + amount * diff : s[c]!
      }
      d[i + 3] = s[i + 3]!
    }
  },
})
