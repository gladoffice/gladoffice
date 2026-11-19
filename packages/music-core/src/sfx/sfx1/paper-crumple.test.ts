// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './paper-crumple'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms, slopeRms } from './measure'

describe('paper-crumple', () => {
  it('paper-crumple passes the common sound checks and renders deterministically', () => {
    expectSound(sound)
  })

  it('paper-crumple packs many bright microfolds into four separate squeezes', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const rmsAt = (a: number, b: number) => rms(x, Math.round(a * sr), Math.round(b * sr))
    const strokes = [[0.03, 0.145], [0.27, 0.375], [0.515, 0.62], [0.75, 0.875]]
    const spaces = [[0.195, 0.226], [0.427, 0.466], [0.678, 0.701]]
    const gap = Math.max(...spaces.map(([a, b]) => rmsAt(a!, b!)))
    for (const [a, b] of strokes) {
      const left = Math.round(a! * sr)
      const right = Math.round(b! * sr)
      const level = rms(x, left, right)
      expect(level).toBeGreaterThan(4 * gap)
      expect(slopeRms(x, left, right) / level).toBeGreaterThan(0.38)
      let rises = 0
      let prev = 0
      const n = Math.round(0.0035 * sr)
      for (let i = left; i + n < right; i += n) {
        const now = rms(x, i, i + n)
        if (prev > 0 && now > prev * 1.5) rises++
        prev = now
      }
      expect(rises).toBeGreaterThan(2)
    }
  })
})
