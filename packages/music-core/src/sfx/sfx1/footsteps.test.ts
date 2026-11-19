// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './footsteps'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('footsteps', () => {
  it('footsteps passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('footsteps finds six heel attacks with a smaller toe rebound at each alternating stride', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const a = (s: number, e: number) => rms(x, Math.round(sr * s), Math.round(sr * e))
    const peaks = [0.012, 0.501, 0.993, 1.521, 2.004, 2.529]
    const toes: number[] = []
    for (const heel of peaks) {
      const strike = a(heel + 0.007, heel + 0.038)
      const between = a(heel + 0.087, heel + 0.102)
      let best = 0
      let bestAt = 0
      for (let t = 0.105; t < 0.160; t += 0.004) {
        const energy = a(heel + t, heel + t + 0.018)
        if (energy > best) {
          best = energy
          bestAt = t
        }
      }
      expect(strike).toBeGreaterThan(1.35 * best)
      expect(best).toBeGreaterThan(1.5 * between)
      expect(best).toBeGreaterThan(4 * a(heel + 0.33, heel + 0.395))
      toes.push(bestAt)
    }
    expect(toes[1]! + toes[3]! + toes[5]!).toBeGreaterThan(toes[0]! + toes[2]! + toes[4]! + 0.018)
  })
})
