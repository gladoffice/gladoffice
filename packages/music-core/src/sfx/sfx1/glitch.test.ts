// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './glitch'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('glitch', () => {
  it('glitch passes the common sound checks and is deterministic', () => {
    expectSound(sound)
  })

  it('glitch has repeated gated packets then abrupt pitch jumps, not a sustained sweep', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const energy = (a: number, b: number) => rms(x, Math.round(sr * a), Math.round(sr * b))
    expect(energy(0.071, 0.082)).toBeLessThan(0.04 * energy(0.026, 0.053))
    expect(energy(0.151, 0.164)).toBeLessThan(0.07 * energy(0.10, 0.128))
    const band = (at: number, hz: number) => {
      let a = 0
      let b = 0
      for (let i = 0; i < 1100; i++) {
        const ph = 2 * Math.PI * hz * i / sr
        const v = x[Math.round(sr * at) + i]! * Math.sin(Math.PI * i / 1100) ** 2
        a += v * Math.sin(ph)
        b += v * Math.cos(ph)
      }
      return Math.hypot(a, b)
    }
    expect(band(0.020, 330)).toBeGreaterThan(4 * band(0.020, 880))
    expect(band(0.175, 880)).toBeGreaterThan(4 * band(0.175, 330))
  })
})
