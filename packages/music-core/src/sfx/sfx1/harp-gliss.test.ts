// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './harp-gliss'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'

describe('harp-gliss', () => {
  it('harp-gliss passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('harp-gliss excites successive major-scale pitches across two octaves', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const trace = (t: number, hz: number) => {
      const begin = Math.round(t * sr)
      const n = Math.round(0.048 * sr)
      let a = 0
      let b = 0
      for (let i = 0; i < n; i++) {
        const v = x[begin + i]! * Math.sin(Math.PI * i / n) ** 2
        a += v * Math.cos(2 * Math.PI * i * hz / sr)
        b += v * Math.sin(2 * Math.PI * i * hz / sr)
      }
      return Math.hypot(a, b) / n
    }
    const semitones = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24]
    let confirmed = 0
    for (const [j, s] of semitones.entries()) {
      const t = 0.0108 + 1.016 * (j / 14) ** 0.91
      const f = 311.13 * 2 ** (s / 12)
      // A 48 ms Hann window resolves this comparison even at the lowest pitch.
      if (trace(t, f) > 3 * trace(t, f * 2 ** (1.5 / 12))) confirmed++
    }
    expect(confirmed).toBe(15)
    expect(trace(1.045, 1244.52)).toBeGreaterThan(0.01)
  })
})
