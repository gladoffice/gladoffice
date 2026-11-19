// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './rimshot'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('rimshot', () => {
  it('rimshot passes the common sound checks and is repeatable', () => {
    expectSound(sound)
  })

  it('rimshot has two separated drum hits then a much brighter, ringing third attack', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const r = (a: number, b: number) => rms(x, Math.round(sr * a), Math.round(sr * b))
    const bright = (a: number, b: number) =>
      slopeRms(x, Math.round(sr * a), Math.round(sr * b)) / r(a, b)
    expect(r(0.01, 0.07)).toBeGreaterThan(4 * r(0.20, 0.25))
    expect(r(0.31, 0.37)).toBeGreaterThan(4 * r(0.51, 0.57))
    expect(r(0.64, 0.70)).toBeGreaterThan(4 * r(0.56, 0.61))
    expect(bright(0.68, 0.85)).toBeGreaterThan(5 * bright(0.33, 0.43))
    expect(r(0.71, 0.75)).toBeGreaterThan(2 * r(1.06, 1.11))
  })
})
