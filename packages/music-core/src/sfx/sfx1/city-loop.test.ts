// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { svf, type Signal } from '../dsp'
import * as sound from './city-loop'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('city-loop', () => {
  it('city-loop is deterministic and passes all common and seam checks', () => {
    expectSound(sound)
  })

  it('city-loop has three gradual near-and-far tire swells above a continuous low road floor', () => {
    const sr = 44_100
    const x = Float64Array.from(renderSfx1(sound, sr))
    const level = (z: Signal, a: number, b: number) => rms(z, Math.round(sr * a), Math.round(sr * b))
    const tire = svf(x, sr, 'band', 1160, 2)
    const road = svf(x, sr, 'low', 280)
    for (const centre of [1.64, 3.984, 6.184]) {
      const near = level(tire, centre - 0.15, centre + 0.15)
      expect(near).toBeGreaterThan(2.4 * level(tire, centre - 0.98, centre - 0.80))
      expect(near).toBeGreaterThan(2.4 * level(tire, centre + 0.81, centre + 0.98))
      expect(level(tire, centre - 0.44, centre - 0.31)).toBeGreaterThan(near * 0.40)
    }
    expect(level(road, 0.02, 0.32)).toBeGreaterThan(0.015)
  })
})
