// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './crickets-loop'
import { expectSound } from './expect-sound'
import { loopSeam } from './measure'
import { renderSfx1 } from './render'

describe('crickets-loop', () => {
  it('crickets-loop passes the common sound checks and is deterministic', () => {
    expectSound(sound)
  })

  it('crickets-loop contains distinct high insect carriers with different pulse cadences and a continuous seam', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const ampAt = (carrier: number, beat: number) => {
      let c = 0
      let s = 0
      const step = Math.round(sr * 0.007)
      const span = Math.round(sr * 0.006)
      for (let i = Math.round(0.25 * sr); i + span < x.length; i += step) {
        let real = 0
        let imag = 0
        for (let j = 0; j < span; j++) {
          const phase = 2 * Math.PI * carrier * j / sr
          const v = x[i + j]! * (1 - Math.cos(2 * Math.PI * j / span))
          real += v * Math.cos(phase)
          imag += v * Math.sin(phase)
        }
        const m = Math.hypot(real, imag)
        const p = 2 * Math.PI * beat * i / sr
        c += m * Math.cos(p)
        s += m * Math.sin(p)
      }
      return Math.hypot(c, s)
    }
    expect(ampAt(3537, 139 / 6)).toBeGreaterThan(3 * ampAt(3537, 166 / 6))
    expect(ampAt(4183, 166 / 6)).toBeGreaterThan(3 * ampAt(4183, 139 / 6))
    expect(loopSeam(x, sr).ratio).toBeLessThan(1.5)
  })
})
