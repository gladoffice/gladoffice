// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './error'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('error', () => {
  it('error passes the common checks at both rates and renders identically', () => {
    expectSound(sound)
  })

  it('error steps down one semitone after its first low buzz', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const period = (at: number) => {
      const start = Math.round(at * sr)
      let best = -1
      let found = 0
      for (let lag = 185; lag <= 240; lag++) {
        let aa = 0
        let bb = 0
        let ab = 0
        for (let i = start; i < start + 2400; i++) {
          const a = x[i]!
          const b = x[i + lag]!
          aa += a * a
          bb += b * b
          ab += a * b
        }
        const r = ab / Math.sqrt(aa * bb)
        if (r > best) { best = r; found = lag }
      }
      return found / sr
    }
    const ratio = period(0.252) / period(0.031)
    expect(ratio).toBeGreaterThan(1.047)
    expect(ratio).toBeLessThan(1.072)
    expect(rms(x, Math.round(0.198 * sr), Math.round(0.213 * sr))).toBeLessThan(0.08 * rms(x, 1700, 3700))
  })
})
