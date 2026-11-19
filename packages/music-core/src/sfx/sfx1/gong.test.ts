// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './gong'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('gong', () => {
  it('gong passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('gong keeps an inharmonic beating plate pair and a diminishing but sustained metal tail', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const line = (hz: number) => {
      const first = Math.round(0.36 * sr)
      const n = Math.round(1.5 * sr)
      let a = 0
      let b = 0
      for (let j = 0; j < n; j++) {
        const sample = x[first + j]! * (1 - Math.cos(2 * Math.PI * j / n))
        const ph = 2 * Math.PI * hz * j / sr
        a += sample * Math.cos(ph)
        b += sample * Math.sin(ph)
      }
      return Math.hypot(a, b)
    }
    expect(line(349.1)).toBeGreaterThan(6 * line(342))
    expect(line(352)).toBeGreaterThan(6 * line(359))
    expect(line(491.6)).toBeGreaterThan(8 * line(5 * 109.4))
    const late = rms(x, Math.round(sr * 2.45), Math.round(sr * 3.05))
    expect(late).toBeGreaterThan(0.005)
    expect(rms(x, Math.round(sr * 0.30), Math.round(sr * 0.75))).toBeGreaterThan(3 * late)
  })
})
