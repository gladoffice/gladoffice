// SPDX-License-Identifier: Apache-2.0
// Filter › Motion blur (docs/spec/image-editor.md, More adjustments and filters → Further
// filters): each pixel the average of the pixels on a line through it, `distance` px long
// at `angle` degrees (0 is horizontal, counter-clockwise), colours weighted by alpha; the
// edges repeat the border pixels.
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
    const n = Math.max(1, Math.round(distance))
    // the line's sample offsets, centred on the pixel
    const offsets: [number, number][] = []
    for (let k = 0; k <= n; k++) {
      const t = k * (distance / n) - distance / 2
      offsets.push([Math.round(Math.cos(a) * t), -Math.round(Math.sin(a) * t)])
    }
    const { width, height } = src
    const s = src.data
    const d = dst.data
    for (let y = 0; y < height; y++) {
      progress?.(y / height)
      for (let x = 0; x < width; x++) {
        let r = 0
        let g = 0
        let b = 0
        let al = 0
        for (const [dx, dy] of offsets) {
          const i =
            (Math.min(height - 1, Math.max(0, y + dy)) * width +
              Math.min(width - 1, Math.max(0, x + dx))) *
            4
          const w = s[i + 3]!
          r += s[i]! * w
          g += s[i + 1]! * w
          b += s[i + 2]! * w
          al += w
        }
        const o = (y * width + x) * 4
        if (al > 0) {
          d[o] = r / al
          d[o + 1] = g / al
          d[o + 2] = b / al
        }
        d[o + 3] = al / offsets.length
      }
    }
  },
})
