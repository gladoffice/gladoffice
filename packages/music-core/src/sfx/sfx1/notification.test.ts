// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './notification'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'

describe('notification', () => {
  it('notification passes the common sound checks and renders deterministically', () => {
    expectSound(sound)
  })

  it('notification has two pitched strikes a fourth apart and a short high-mode bloom', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const amp = (hz: number, from: number, length: number) => {
      let re = 0
      let im = 0
      const n = Math.round(sr * length)
      for (let j = 0; j < n; j++) {
        const w = (1 - Math.cos(2 * Math.PI * j / n)) / n
        const p = 2 * Math.PI * hz * j / sr
        const v = x[Math.round(sr * from) + j]! * w
        re += v * Math.cos(p)
        im += v * Math.sin(p)
      }
      return Math.hypot(re, im)
    }
    const f = 523.25
    const g = f * 4 / 3
    expect(amp(f, 0.055, 0.070)).toBeGreaterThan(8 * amp(g, 0.055, 0.070))
    expect(amp(g, 0.236, 0.065)).toBeGreaterThan(4 * amp(f, 0.236, 0.065))
    expect(amp(3.96 * f, 0.004, 0.027)).toBeGreaterThan(0.09 * amp(f, 0.004, 0.027))
    expect(amp(3.96 * f, 0.004, 0.027)).toBeGreaterThan(8 * amp(3.96 * f, 0.10, 0.027))
  })
})
