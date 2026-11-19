// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './drop'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms } from './measure'

describe('drop', () => {
  it('drop passes the common sound checks and renders deterministically', () => {
    expectSound(sound)
  })

  it('drop starts with falling pitch then strikes a separate low landing with a measurable sub component', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const hz = (t: number) => {
      const at = Math.round(t * sr)
      const n = Math.round(0.055 * sr)
      let crosses = 0
      for (let i = at + 1; i < at + n; i++) if (x[i - 1]! <= 0 && x[i]! > 0) crosses++
      return crosses * sr / n
    }
    expect(hz(0.012)).toBeGreaterThan(2.8 * hz(0.24))
    const pre = rms(x, Math.round(0.32 * sr), Math.round(0.37 * sr))
    const landed = rms(x, Math.round(0.405 * sr), Math.round(0.47 * sr))
    expect(landed).toBeGreaterThan(3 * pre)
    const a = Math.round(0.64 * sr)
    const b = Math.round(0.79 * sr)
    let re = 0
    let im = 0
    for (let j = a; j < b; j++) {
      const q = 2 * Math.PI * 51 * j / sr
      re += x[j]! * Math.cos(q)
      im += x[j]! * Math.sin(q)
    }
    expect(Math.hypot(re, im) / (b - a)).toBeGreaterThan(0.45 * rms(x, a, b))
  })
})
