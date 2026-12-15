// SPDX-License-Identifier: Apache-2.0
// Filter › Motion blur (docs/spec/image-editor.md, More adjustments and filters → Further
// filters): each pixel the average of the pixels on a line through it, `distance` px long
// at `angle` degrees (0 is horizontal, counter-clockwise), colours weighted by alpha; the
// edges repeat the border pixels. A running sum slides along each line, so the cost does not
// grow with the distance.
import { within } from './blur'
import { defineFilter } from './def'

export default defineFilter({
  name: 'motionBlur',
  defaults: () => ({ angle: 0, blurDistance: 10 }),
  fields: [
    { key: 'angle', kind: 'range', min: -180, max: 180, unit: '°' },
    { key: 'blurDistance', kind: 'range', min: 1, max: 200, px: true },
  ],
  render: (values) => (src, dst, progress) => {
    const distance = within(values.blurDistance, 1, 200)
    const a = (within(values.angle, -180, 180) * Math.PI) / 180
    const cos = Math.cos(a)
    const sin = -Math.sin(a)
    const { width, height } = src
    // walk one pixel at a time along the axis nearer the line (p), the other (q) following
    // the slope: every line of the picture at that angle, rasterised once
    const flat = Math.abs(cos) >= Math.abs(sin)
    const along = flat ? width : height
    const across = flat ? height : width
    const slope = flat ? sin / cos : cos / sin
    const stepP = flat ? 4 : width * 4
    const stepQ = flat ? width * 4 : 4
    const half = Math.round((Math.abs(flat ? cos : sin) * distance) / 2)
    const count = 2 * half + 1
    const shift = Int32Array.from({ length: along }, (_, p) => Math.round(slope * p))
    // shift is monotonic, so its ends are its extremes
    const low = Math.min(0, shift[0]!, shift[along - 1]!)
    const high = Math.max(0, shift[0]!, shift[along - 1]!)
    const s = src.data
    const d = dst.data
    const index = (p: number, line: number): number => {
      const pc = p < 0 ? 0 : p >= along ? along - 1 : p
      const q = line + shift[pc]!
      return pc * stepP + (q < 0 ? 0 : q >= across ? across - 1 : q) * stepQ
    }
    const lines = across + high - low
    for (let line = -high; line < across - low; line++) {
      progress?.((line + high) / lines)
      let r = 0
      let g = 0
      let b = 0
      let al = 0
      for (let k = -half; k <= half; k++) {
        const i = index(k, line)
        const w = s[i + 3]!
        r += s[i]! * w
        g += s[i + 1]! * w
        b += s[i + 2]! * w
        al += w
      }
      for (let p = 0; p < along; p++) {
        const q = line + shift[p]!
        if (q >= 0 && q < across) {
          const o = p * stepP + q * stepQ
          if (al > 0) {
            d[o] = r / al
            d[o + 1] = g / al
            d[o + 2] = b / al
          }
          d[o + 3] = al / count
        }
        const i = index(p + half + 1, line)
        const w = s[i + 3]!
        r += s[i]! * w
        g += s[i + 1]! * w
        b += s[i + 2]! * w
        al += w
        const j = index(p - half, line)
        const v = s[j + 3]!
        r -= s[j]! * v
        g -= s[j + 1]! * v
        b -= s[j + 2]! * v
        al -= v
      }
    }
  },
})
