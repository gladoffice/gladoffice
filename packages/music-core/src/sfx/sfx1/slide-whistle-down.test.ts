// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './slide-whistle-down'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'

describe('slide-whistle-down', () => {
  it('slide-whistle-down passes the common sound checks reproducibly', () => {
    expectSound(sound)
  })

  it('slide-whistle-down traces a continuous downward pitch contour of more than an octave', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    // Hysteresis ignores small crossings made by the breath component.
    const pitch = (start: number) => {
      const a = Math.round(start * sr)
      const n = Math.round(0.06 * sr)
      let count = 0
      let armed = false
      for (let i = a; i < a + n; i++) {
        if (x[i]! < -0.025) armed = true
        if (armed && x[i]! > 0.025) {
          count++
          armed = false
        }
      }
      return count * sr / n
    }
    const early = pitch(0.09)
    const middle = pitch(0.47)
    const late = pitch(0.83)
    expect(early).toBeGreaterThan(2.25 * late)
    expect(early).toBeGreaterThan(1.22 * middle)
    expect(middle).toBeGreaterThan(1.22 * late)
  })
})
