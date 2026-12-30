// SPDX-License-Identifier: Apache-2.0
// Filter › Comic (docs/spec/image-editor.md, More adjustments and filters → Light and style
// effects): flat areas of stronger colour in a few steps of lightness, with black ink lines
// where a fine and a coarse blur of the picture differ (a difference of Gaussians).
import { luma } from '../adjust/maths'
import { blurValues, within } from './blur'
import { defineFilter } from './def'
import reduceNoise from './reduce-noise'
import { blank } from '../pixels'

export default defineFilter({
  name: 'comic',
  defaults: () => ({ colorSteps: 5, lineWidth: 2, amount: 60 }),
  fields: [
    { key: 'colorSteps', kind: 'range', min: 2, max: 12 },
    { key: 'lineWidth', kind: 'range', min: 0.5, max: 10, step: 0.5, px: true },
    { key: 'amount', kind: 'range', min: 0, max: 100, unit: '%' },
  ],
  render: (values) => (src, dst, progress) => {
    const steps = Math.round(within(values.colorSteps, 2, 12))
    const width1 = within(values.lineWidth, 0.2, 10)
    const ink = within(values.amount, 0, 100) / 100
    const { width, height } = src
    const smooth = blank(width, height)
    reduceNoise.render({ strength: 45, preserveDetails: 0 })(src, smooth)
    reduceNoise.render({ strength: 45, preserveDetails: 0 })(smooth, dst)
    progress?.(0.5)
    const d = dst.data
    const fine = new Float32Array(width * height)
    for (let p = 0, i = 0; p < fine.length; p++, i += 4) fine[p] = luma(d[i]!, d[i + 1]!, d[i + 2]!)
    const coarse = fine.slice()
    blurValues(fine, width, height, width1 * 0.6)
    blurValues(coarse, width, height, width1 * 0.96)
    progress?.(0.8)
    for (let p = 0, i = 0; p < fine.length; p++, i += 4) {
      const l = luma(d[i]!, d[i + 1]!, d[i + 2]!) || 1
      // each step flat, with a short soft edge between two
      const at = (l / 255) * steps
      const low = Math.floor(at)
      const t = Math.min(1, Math.max(0, (at - low - 0.5) * 6 + 0.5))
      const flat = (Math.min(steps, low + t) / steps) * 235 + 20
      const line = Math.min(1, Math.max(0, (coarse[p]! - fine[p]! - 2 + ink) * 0.35)) * ink
      for (let c = 0; c < 3; c++) {
        const colour = flat + (d[i + c]! - l) * (flat / l) ** 0.5 * 1.45
        d[i + c] = colour * (1 - line)
      }
      d[i + 3] = src.data[i + 3]!
    }
  },
})
