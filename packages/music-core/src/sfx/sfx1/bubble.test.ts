// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './bubble'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('bubble', () => {
  it('bubble passes the common sound checks and is deterministic', () => {
    expectSound(sound)
  })

  it('bubble rises substantially in frequency over one damped liquid strike', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const rate = (at: number, duration: number) => {
      let n = 0
      const i0 = Math.round(at * sr)
      const i1 = i0 + Math.round(duration * sr)
      for (let i = i0 + 1; i < i1; i++) if (x[i - 1]! <= 0 && x[i]! > 0) n++
      return n / duration
    }
    expect(rate(0.082, 0.052)).toBeGreaterThan(1.39 * rate(0.012, 0.04))
    expect(rms(x, 600, 3000)).toBeGreaterThan(4 * rms(x, 5650, 8200))
  })
})
