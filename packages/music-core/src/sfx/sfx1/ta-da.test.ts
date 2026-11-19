// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './ta-da'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('ta-da', () => {
  it('ta-da passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('ta-da separates a short pickup from a sustained bright major reveal', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const level = (a: number, b: number) => rms(x, Math.round(a * sr), Math.round(b * sr))
    expect(level(0.015, 0.085)).toBeGreaterThan(8 * level(0.22, 0.26))
    expect(level(0.37, 0.47)).toBeGreaterThan(8 * level(0.22, 0.26))
    const bin = (hz: number) => {
      let a = 0
      let b = 0
      const n = Math.round(0.10 * sr)
      for (let i = 0; i < n; i++) {
        const t = i / sr
        const v = x[Math.round(0.37 * sr) + i]! * Math.sin(Math.PI * i / n) ** 2
        a += v * Math.cos(2 * Math.PI * hz * t)
        b += v * Math.sin(2 * Math.PI * hz * t)
      }
      return Math.hypot(a, b) / n
    }
    const minor = bin(554.37)
    for (const hz of [466.16, 587.33, 698.46]) expect(bin(hz)).toBeGreaterThan(5 * minor)
    expect(bin(3 * 466.16)).toBeGreaterThan(0.09 * bin(466.16))
  })
})
