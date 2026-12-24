// SPDX-License-Identifier: Apache-2.0
// Filter › Vignette (docs/spec/image-editor.md, More adjustments and filters → Film grain and
// Vignette): darkens (or lightens) towards the corners in linear light, so the hue is kept
// and the corners never wash grey.
import { within } from './blur'
import { defineFilter } from './def'

const GAMMA = 2.2
/** Amount 100 % takes this many stops off at full strength */
const STOPS = 3
const LINEAR = Float32Array.from({ length: 256 }, (_, v) => (v / 255) ** GAMMA)
const encode = (v: number) => 255 * v ** (1 / GAMMA)

export default defineFilter({
  name: 'vignette',
  defaults: () => ({ amount: 40, size: 50, feather: 60, roundness: 0 }),
  fields: [
    { key: 'amount', kind: 'range', min: -100, max: 100, unit: '%' },
    { key: 'size', kind: 'range', min: 0, max: 100, unit: '%' },
    { key: 'feather', kind: 'range', min: 0, max: 100, unit: '%' },
    { key: 'roundness', kind: 'range', min: -100, max: 100 },
  ],
  framed: () => true,
  render: (values) => (src, dst, progress) => {
    const amount = within(values.amount, -100, 100) / 100
    const start = within(values.size, 0, 100) / 100
    const feather = Math.max(0.01, within(values.feather, 0, 100) / 100)
    const round = within(values.roundness, -100, 100) / 100
    const { width, height } = src
    const s = src.data
    const d = dst.data
    d.set(s)
    if (!amount || !width || !height) return
    // an ellipse through the corners: the picture's aspect at roundness 0, a circle at 100,
    // stretched past the aspect below 0
    const hw = width / 2
    const hh = height / 2
    const hd = Math.hypot(hw, hh)
    const e = 1 - round
    const rx = hd * ((Math.SQRT2 * hw) / hd) ** e
    const ry = hd * ((Math.SQRT2 * hh) / hd) ** e
    // scaled so that the ellipse passes through the corners at any roundness
    const corner = Math.hypot(hw / rx, hh / ry)
    const ax = rx * corner
    const ay = ry * corner
    const lighten = amount < 0
    const stops = STOPS * Math.abs(amount)
    for (let y = 0; y < height; y++) {
      const dy = (y + 0.5 - hh) / ay
      for (let x = 0; x < width; x++) {
        const dx = (x + 0.5 - hw) / ax
        const t = (Math.sqrt(dx * dx + dy * dy) - start) / feather
        if (t <= 0) continue
        const f = t >= 1 ? 1 : t * t * (3 - 2 * t)
        const gain = 2 ** (-stops * f)
        const i = (y * width + x) * 4
        for (let c = i; c < i + 3; c++) {
          const v = LINEAR[s[c]!]!
          d[c] = encode(lighten ? 1 - (1 - v) * gain : v * gain)
        }
      }
      if (progress && (y & 63) === 63) progress(y / height)
    }
  },
})
