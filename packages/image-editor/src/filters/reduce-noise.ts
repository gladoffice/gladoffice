// SPDX-License-Identifier: Apache-2.0
// Filter › Reduce noise (docs/spec/image-editor.md, More adjustments and filters): a 5 × 5
// bilateral filter, which averages neighbours of a similar colour only, so edges stay.
// Strength (1–10) widens the colours it counts as similar; Preserve details (0–100 %) narrows
// them again. Colours are weighted by alpha.
import { within } from './blur'
import { defineFilter } from './def'

const R = 2

export default defineFilter({
  name: 'reduceNoise',
  defaults: () => ({ strength: 6, preserveDetails: 50 }),
  fields: [
    { key: 'strength', kind: 'range', min: 1, max: 10 },
    { key: 'preserveDetails', kind: 'range', min: 0, max: 100, unit: '%' },
  ],
  render: (values) => (src, dst, progress) => {
    const sigma =
      within(values.strength, 1, 10) *
      6 *
      (1 - (0.9 * within(values.preserveDetails, 0, 100)) / 100)
    // weights by the mean channel difference (0–255) and by the distance (σ 1.5 px)
    const range = Float32Array.from({ length: 256 }, (_, v) =>
      Math.exp(-(v * v) / (2 * sigma * sigma)),
    )
    const space = Float32Array.from({ length: (2 * R + 1) ** 2 }, (_, i) => {
      const dx = (i % (2 * R + 1)) - R
      const dy = Math.floor(i / (2 * R + 1)) - R
      return Math.exp(-(dx * dx + dy * dy) / (2 * 1.5 * 1.5))
    })
    const { width, height } = src
    const s = src.data
    const d = dst.data
    for (let y = 0; y < height; y++) {
      progress?.(y / height)
      for (let x = 0; x < width; x++) {
        const i = (y * width + x) * 4
        let r = 0
        let g = 0
        let b = 0
        let a = 0
        let total = 0
        for (let dy = -R; dy <= R; dy++) {
          const ny = y + dy
          if (ny < 0 || ny >= height) continue
          for (let dx = -R; dx <= R; dx++) {
            const nx = x + dx
            if (nx < 0 || nx >= width) continue
            const j = (ny * width + nx) * 4
            const diff =
              (Math.abs(s[j]! - s[i]!) +
                Math.abs(s[j + 1]! - s[i + 1]!) +
                Math.abs(s[j + 2]! - s[i + 2]!)) /
              3
            const w = space[(dy + R) * (2 * R + 1) + dx + R]! * range[Math.round(diff)]!
            const wa = w * s[j + 3]!
            r += wa * s[j]!
            g += wa * s[j + 1]!
            b += wa * s[j + 2]!
            a += wa
            total += w
          }
        }
        if (a > 0) {
          d[i] = r / a
          d[i + 1] = g / a
          d[i + 2] = b / a
        } else d.set(s.subarray(i, i + 3), i)
        d[i + 3] = a / total
      }
    }
  },
})
