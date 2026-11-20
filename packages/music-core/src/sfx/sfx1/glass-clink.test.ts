// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './glass-clink'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('glass-clink', () => {
  it('glass-clink passes the common checks and is deterministic', () => {
    expectSound(sound)
  })

  it('glass-clink retains two close high rim pitches in a single clean ringing decay', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const mode = (hz: number) => {
      const n = Math.round(0.15 * sr)
      const start = Math.round(0.38 * sr)
      let re = 0
      let im = 0
      for (let i = 0; i < n; i++) {
        const v = x[start + i]! * Math.sin(Math.PI * i / n) ** 2
        const angle = 2 * Math.PI * hz * i / sr
        re += v * Math.cos(angle)
        im += v * Math.sin(angle)
      }
      return Math.hypot(re, im) / n
    }
    const strongest = (lo: number, hi: number) => {
      let found = 0
      for (let f = lo; f < hi; f += 4) found = Math.max(found, mode(f))
      return found
    }
    const space = strongest(1811, 1834)
    expect(strongest(1760, 1799)).toBeGreaterThan(6 * space)
    expect(strongest(1852, 1887)).toBeGreaterThan(6 * space)
    expect(rms(x, 12000, 18500)).toBeGreaterThan(4 * rms(x, 41000, 49000))
    expect(rms(x, 12000, 18500)).toBeGreaterThan(0.025)
  })
})
