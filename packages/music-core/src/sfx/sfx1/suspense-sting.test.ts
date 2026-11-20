// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './suspense-sting'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('suspense-sting', () => {
  it('suspense-sting passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('suspense-sting swells on dissonant bass notes beneath a separately pulsing high voice', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const energy = (hz: number, at: number, sec: number) => {
      const n = Math.round(sec * sr)
      const off = Math.round(at * sr)
      let real = 0
      let imag = 0
      for (let j = 0; j < n; j++) {
        const v = x[off + j]! * (1 - Math.cos(2 * Math.PI * j / n))
        const p = 2 * Math.PI * hz * j / sr
        real += v * Math.cos(p)
        imag += v * Math.sin(p)
      }
      return Math.hypot(real, imag) / n
    }
    expect(rms(x, sr, Math.round(sr * 1.65))).toBeGreaterThan(3 * rms(x, 0, Math.round(sr * 0.3)))
    expect(energy(117.05, 0.9, 0.55)).toBeGreaterThan(6 * energy(105, 0.9, 0.55))
    expect(energy(124.13, 0.9, 0.55)).toBeGreaterThan(6 * energy(140, 0.9, 0.55))
    const high = energy(1178, 1.716, 0.015)
    expect(high).toBeGreaterThan(2.1 * energy(1178, 1.773, 0.015))
  })
})
