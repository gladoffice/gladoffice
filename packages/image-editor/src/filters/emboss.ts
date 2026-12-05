// SPDX-License-Identifier: Apache-2.0
// Filter › Emboss (docs/spec/image-editor.md, More adjustments and filters → Further filters):
// the picture as grey relief lit from `angle` degrees: mid grey plus the difference of the
// lightness `height` px towards the light and away from it, times `amount` %; alpha unchanged.
import { luma } from '../adjust/maths'
import { within } from './blur'
import { defineFilter } from './def'

export default defineFilter({
  name: 'emboss',
  defaults: () => ({ angle: 135, embossHeight: 3, amount: 100 }),
  fields: [
    { key: 'angle', kind: 'range', min: -180, max: 180, unit: '°' },
    { key: 'embossHeight', kind: 'range', min: 1, max: 10, px: true },
    { key: 'amount', kind: 'range', min: 1, max: 500, unit: '%' },
  ],
  render: (values) => (src, dst) => {
    const a = (within(values.angle, -180, 180) * Math.PI) / 180
    const h = within(values.embossHeight, 1, 10)
    const k = within(values.amount, 1, 500) / 100
    const dx = Math.round(Math.cos(a) * h)
    const dy = -Math.round(Math.sin(a) * h)
    const { width, height } = src
    const s = src.data
    const d = dst.data
    const at = (x: number, y: number) => {
      const i =
        (Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))) * 4
      return luma(s[i]!, s[i + 1]!, s[i + 2]!)
    }
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const v = 128 + (at(x + dx, y + dy) - at(x - dx, y - dy)) * k
        const o = (y * width + x) * 4
        d[o] = d[o + 1] = d[o + 2] = v
        d[o + 3] = s[o + 3]!
      }
  },
})
