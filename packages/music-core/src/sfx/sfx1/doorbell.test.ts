// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './doorbell'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'

describe('doorbell', () => {
  it('doorbell passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('doorbell drops a major third on the second strike', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const frequency = (at: number) => {
      const begin = Math.round(at * sr)
      const end = begin + Math.round(0.16 * sr)
      let first = -1
      let last = 0
      let count = 0
      for (let i = begin + 1; i < end; i++) {
        if (x[i - 1]! < 0 && x[i]! >= 0) {
          if (first < 0) first = i
          last = i
          count++
        }
      }
      return sr * (count - 1) / (last - first)
    }
    const high = frequency(0.22)
    const low = frequency(0.91)
    expect(high).toBeGreaterThan(865)
    expect(low).toBeLessThan(710)
    expect(12 * Math.log2(high / low)).toBeCloseTo(4, 1)
  })
})
