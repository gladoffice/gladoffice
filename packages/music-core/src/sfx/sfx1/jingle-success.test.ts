// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './jingle-success'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'

describe('jingle-success', () => {
  it('jingle-success passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('jingle-success rises in four short bell attacks, then holds all three major chord tones together', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const energy = (at: number, hz: number) => {
      let re = 0
      let im = 0
      const n = Math.round(0.072 * sr)
      for (let i = 0; i < n; i++) {
        const p = 2 * Math.PI * hz * i / sr
        const v = x[Math.round(at * sr) + i]! * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / n))
        re += v * Math.cos(p)
        im += v * Math.sin(p)
      }
      return Math.hypot(re, im) / n
    }
    for (const [j, at] of [0.015, 0.175, 0.385, 0.546].entries()) {
      const f = 587.33 * 2 ** ([0, 2, 4, 7][j]! / 12)
      expect(energy(at, f)).toBeGreaterThan(3 * energy(at, f * 1.08))
    }
    const off = energy(0.89, 587.33 * 2 ** (3 / 12))
    for (const step of [0, 4, 7]) expect(energy(0.89, 587.33 * 2 ** (step / 12))).toBeGreaterThan(6 * off)
  })
})
