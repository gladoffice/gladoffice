// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './confirm'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'

describe('confirm', () => {
  it('confirm passes the common checks at both rates and renders identically', () => {
    expectSound(sound)
  })

  it('confirm rises from the first clear pitch to a major third above it', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const amplitude = (start: number, hz: number) => {
      let a = 0
      let b = 0
      for (let j = 0; j < 1800; j++) {
        const ph = j * 2 * Math.PI * hz / sr
        const v = x[Math.floor(start * sr) + j]! * Math.sin(Math.PI * j / 1800) ** 2
        a += v * Math.sin(ph)
        b += v * Math.cos(ph)
      }
      return Math.hypot(a, b)
    }
    expect(amplitude(0.012, 587.33)).toBeGreaterThan(8 * amplitude(0.012, 739.99))
    expect(amplitude(0.139, 739.99)).toBeGreaterThan(5 * amplitude(0.139, 587.33))
  })
})
