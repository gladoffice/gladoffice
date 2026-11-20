// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './bird-chirp'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('bird-chirp', () => {
  it('bird-chirp passes the common sound checks and is deterministic', () => {
    expectSound(sound)
  })

  it('bird-chirp consists of one rising syllable and one falling syllable with a quiet break', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const k = (t: number) => Math.round(t * sr)
    const f = (at: number) => {
      let count = 0
      for (let i = k(at) + 1; i < k(at + 0.025); i++) if (x[i - 1]! <= 0 && x[i]! > 0) count++
      return count / 0.025
    }
    expect(f(0.130)).toBeGreaterThan(1.27 * f(0.030))
    expect(f(0.282)).toBeGreaterThan(1.23 * f(0.452))
    expect(rms(x, k(0.186), k(0.236))).toBeLessThan(0.012 * rms(x, k(0.05), k(0.13)))
  })
})
