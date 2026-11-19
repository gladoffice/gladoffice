// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './message'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms } from './measure'

describe('message', () => {
  it('message passes the common sound checks and renders deterministically', () => {
    expectSound(sound)
  })

  it('message has two separate blips and both slide down, rather than ringing at fixed pitch', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const rate = (t: number) => {
      const a = Math.round(sr * t)
      const n = Math.round(sr * 0.028)
      let cycles = 0
      for (let i = a + 1; i < a + n; i++) if (x[i - 1]! <= 0 && x[i]! > 0) cycles++
      return cycles * sr / n
    }
    for (const t of [0, 0.13]) {
      expect(rate(t + 0.006)).toBeGreaterThan(1.25 * rate(t + 0.058))
      expect(rms(x, Math.round(sr * (t + 0.009)), Math.round(sr * (t + 0.038)))).toBeGreaterThan(5 * rms(x, Math.round(sr * 0.108), Math.round(sr * 0.127)))
    }
  })
})
