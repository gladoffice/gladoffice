// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './thunder-distant'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('thunder-distant', () => {
  it('thunder-distant passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('thunder-distant swells gently without an initial crack or a bright impact band', () => {
    const sr = 22_050
    const x = renderSfx1(sound, sr)
    const at = (a: number, b: number) => rms(x, Math.round(sr * a), Math.round(sr * b))
    expect(at(0.23, 0.53)).toBeGreaterThan(4 * at(0.0, 0.035))
    const lo = Math.round(sr * 0.07)
    const hi = Math.round(sr * 1.25)
    let diff = 0
    for (let i = lo; i < hi; i++) diff += (x[i]! - x[i - 1]!) ** 2
    expect(Math.sqrt(diff / (hi - lo)) / rms(x, lo, hi)).toBeLessThan(0.12)
    expect(at(1.4, 2)).toBeGreaterThan(0.012)
  })
})
