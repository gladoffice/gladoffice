// SPDX-License-Identifier: Apache-2.0
// Filter › Halation (docs/spec/image-editor.md, More adjustments and filters → Light and style
// effects): the red-orange glow round bright lights on film, whose light passes the emulsion,
// comes back from the base and lights the red layer again. Added in linear light.
import { blurValues, within } from './blur'
import { defineFilter } from './def'
import { encodeLinear, LINEAR } from './light'

/** how much of the glow each layer of the film takes: red lies nearest the base */
const TINT = [1, 0.3, 0.06] as const

export default defineFilter({
  name: 'halation',
  defaults: () => ({ amount: 80, radius: 12, threshold: 180 }),
  fields: [
    { key: 'amount', kind: 'range', min: 0, max: 100, unit: '%' },
    { key: 'radius', kind: 'range', min: 1, max: 100, px: true },
    { key: 'threshold', kind: 'range', min: 0, max: 254 },
  ],
  render: (values) => (src, dst, progress) => {
    const amount = (within(values.amount, 0, 100) / 100) * 2
    const radius = within(values.radius, 0.1, 100)
    const from = LINEAR[Math.round(within(values.threshold, 0, 254))]!
    const { width, height } = src
    const s = src.data
    const d = dst.data
    d.set(s)
    if (!amount) return
    const light = new Float32Array(width * height)
    for (let p = 0, i = 0; p < light.length; p++, i += 4) {
      const l = 0.2126 * LINEAR[s[i]!]! + 0.7152 * LINEAR[s[i + 1]!]! + 0.0722 * LINEAR[s[i + 2]!]!
      if (l > from) light[p] = ((l - from) / (1 - from)) * (s[i + 3]! / 255)
    }
    // near the light the glow is strong and short, far from it weak and long
    const far = light.slice()
    blurValues(light, width, height, radius / 2)
    progress?.(0.3)
    blurValues(far, width, height, radius * 1.5)
    progress?.(0.7)
    for (let p = 0, i = 0; p < light.length; p++, i += 4) {
      const glow = amount * (0.55 * light[p]! + 0.45 * far[p]!)
      if (glow < 1e-4) continue
      for (let c = 0; c < 3; c++) {
        const v = LINEAR[s[i + c]!]!
        d[i + c] = encodeLinear(1 - (1 - v) * Math.exp(-glow * TINT[c]!))
      }
    }
  },
})
