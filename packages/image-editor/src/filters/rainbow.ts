// SPDX-License-Identifier: Apache-2.0
// Filter › Rainbow (docs/spec/image-editor.md, More adjustments and filters → Flare and
// rainbow): a bow of light with its top at a place of the picture, red outside and violet
// inside, that fades towards its ends; the sky inside it is a little lighter. Added in linear
// light; every length is a share of the picture's longer side, so a reduced preview shows
// what OK applies.
import { within } from './blur'
import { defineFilter } from './def'
import { addLight } from './light'

const bump = (t: number, at: number, wide: number) => Math.exp(-(((t - at) / wide) ** 2))

export default defineFilter({
  name: 'rainbow',
  defaults: () => ({ amount: 60, placeX: 50, placeY: 20, size: 60, angle: 0, width: 14 }),
  fields: [
    { key: 'amount', kind: 'range', min: 0, max: 100, unit: '%' },
    { key: 'placeX', kind: 'range', min: -50, max: 150, step: 0.1, unit: '%' },
    { key: 'placeY', kind: 'range', min: -50, max: 150, step: 0.1, unit: '%' },
    { key: 'size', kind: 'range', min: 5, max: 200, unit: '%' },
    { key: 'angle', kind: 'range', min: -180, max: 180, unit: '°' },
    { key: 'width', kind: 'range', min: 2, max: 50, unit: '%' },
  ],
  place: { turn: -90, reach: 0.5 },
  framed: () => true,
  render: (values) => (src, dst, progress) => {
    const amount = within(values.amount, 0, 100) / 100
    const { width, height } = src
    const radius = (within(values.size, 5, 200) / 100) * Math.max(width, height)
    const band = (radius * within(values.width, 2, 50)) / 100
    // from the bow's top to its middle: down at 0°
    const angle = ((within(values.angle, -180, 180) - 90) * Math.PI) / 180
    const [ux, uy] = [Math.cos(angle), -Math.sin(angle)]
    const cx = (within(values.placeX, -50, 150) / 100) * width + ux * radius
    const cy = (within(values.placeY, -50, 150) / 100) * height + uy * radius
    addLight(src, dst, progress, (x, y, out) => {
      const [dx, dy] = [x - cx, y - cy]
      const r = Math.hypot(dx, dy)
      // across the band: 0 its inner edge, 1 its outer one; the place lies in its middle
      const t = (r - radius) / band + 0.5
      if (t > 1.6 || !r) return
      // the ends fade out a little above the height of the middle
      const up = -(dx * ux + dy * uy) / r
      const s = Math.min(1, Math.max(0, (up + 0.05) / 0.45))
      const light = amount * s * s * (3 - 2 * s)
      if (!light) return
      const inside = t < 0.5 ? 0.02 * Math.min(1, 0.5 - t) : 0
      out[0] = light * (0.6 * bump(t, 0.84, 0.22) + 0.16 * bump(t, 0.06, 0.14) + inside)
      out[1] = light * (0.5 * bump(t, 0.55, 0.2) + inside)
      out[2] = light * (0.6 * bump(t, 0.24, 0.2) + inside)
    })
  },
})
