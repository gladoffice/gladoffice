// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './rise'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms, slopeRms } from './measure'

describe('rise', () => {
  it('rise passes the common sound checks and renders deterministically', () => {
    expectSound(sound)
  })

  it('rise keeps a tonal centre while the glide nearly doubles its pitch and adds upper partials', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const count = (a: number, b: number) => {
      let n = 0
      for (let i = Math.round(a * sr) + 1; i < Math.round(b * sr); i++) if (x[i - 1]! <= 0 && x[i]! > 0) n++
      return n / (b - a)
    }
    const lo = count(0.045, 0.145)
    const hi = count(1.35, 1.45)
    expect(lo).toBeGreaterThan(300)
    expect(lo).toBeLessThan(345)
    expect(hi / lo).toBeGreaterThan(1.88)
    expect(hi / lo).toBeLessThan(2.12)
    const air = (a: number, b: number, hz: number) => {
      const start = Math.round(a * sr)
      const end = Math.round(b * sr)
      return slopeRms(x, start, end) / rms(x, start, end) / (2 * Math.sin(Math.PI * hz / sr))
    }
    expect(air(1.35, 1.45, hi)).toBeGreaterThan(1.13 * air(0.045, 0.145, lo))
  })
})
