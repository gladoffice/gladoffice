// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './bonk'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('bonk', () => {
  it('bonk passes the common checks and is deterministic', () => {
    expectSound(sound)
  })

  it('bonk knocks once then quickly falls in pitch as the woody cavity dies', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const periodHz = (a: number, b: number) => {
      const crossings: number[] = []
      for (let i = Math.round(a * sr) + 1; i < Math.round(b * sr); i++) {
        if (x[i - 1]! < 0 && x[i]! >= 0) crossings.push(i - x[i]! / (x[i]! - x[i - 1]!))
      }
      return (crossings.length - 1) * sr / (crossings[crossings.length - 1]! - crossings[0]!)
    }
    const strike = periodHz(0.006, 0.026)
    const cavity = periodHz(0.080, 0.130)
    expect(strike / cavity).toBeGreaterThan(1.65)
    expect(cavity).toBeGreaterThan(200)
    expect(cavity).toBeLessThan(270)
    expect(rms(x, 500, 1700)).toBeGreaterThan(12 * rms(x, 8700, 12000))
  })
})
