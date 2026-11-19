// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './phone-vibrate'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('phone-vibrate', () => {
  it('phone-vibrate passes the common sound checks reproducibly', () => {
    expectSound(sound)
  })

  it('phone-vibrate has two separate buzzes that carry the same short periodic motor cycle', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const level = (a: number, b: number) => rms(x, Math.round(a * sr), Math.round(b * sr))
    expect(level(0.18, 0.36)).toBeGreaterThan(8 * level(0.61, 0.69))
    expect(level(0.86, 1)).toBeGreaterThan(8 * level(0.61, 0.69))
    const corr = (at: number, lag: number) => {
      let same = 0
      let power = 0
      for (let i = Math.round(sr * at); i < Math.round(sr * (at + 0.1)); i++) {
        same += x[i]! * x[i + lag]!
        power += x[i]! ** 2
      }
      return same / power
    }
    for (const [at, hz] of [[0.24, 147], [0.92, 151]]) {
      expect(corr(at!, Math.round(sr / hz!))).toBeGreaterThan(0.8)
      expect(corr(at!, Math.round(sr / (2 * hz!)))).toBeLessThan(0.05)
    }
  })
})
