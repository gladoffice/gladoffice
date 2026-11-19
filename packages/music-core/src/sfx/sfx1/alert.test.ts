// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './alert'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms } from './measure'

describe('alert', () => {
  it('alert passes the common sound checks and renders deterministically', () => {
    expectSound(sound)
  })

  it('alert forms exactly three mid-register call islands separated by quiet intervals', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const step = Math.round(0.01 * sr)
    const starts: number[] = []
    let prior = false
    for (let i = 0; i + step <= x.length; i += step) {
      const now = rms(x, i, i + step) > 0.035
      if (now && !prior) starts.push(i / sr)
      prior = now
    }
    expect(starts).toHaveLength(3)
    expect(starts[1]! - starts[0]!).toBeCloseTo(0.27, 1)
    expect(starts[2]! - starts[1]!).toBeCloseTo(0.27, 1)
    for (const t of starts) {
      let crossings = 0
      const at = Math.round((t + 0.04) * sr)
      for (let i = at; i < at + Math.round(0.075 * sr); i++) if (x[i]! <= 0 && x[i + 1]! > 0) crossings++
      expect(crossings / 0.075).toBeGreaterThan(515)
      expect(crossings / 0.075).toBeLessThan(660)
    }
  })
})
