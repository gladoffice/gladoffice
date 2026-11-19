// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './win'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('win', () => {
  it('win passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('win spans two octaves in a fast arpeggio and sustains a separate chord afterwards', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const frequency = (at: number) => {
      const first = Math.round(at * sr)
      const last = first + Math.round(0.055 * sr)
      let count = 0
      for (let i = first + 1; i < last; i++) if (x[i - 1]! <= 0 && x[i]! > 0) count++
      return count * sr / (last - first)
    }
    const first = frequency(0.018)
    const middle = frequency(0.29)
    const last = frequency(0.565)
    expect(first).toBeGreaterThan(260)
    expect(middle / first).toBeGreaterThan(1.8)
    expect(last / first).toBeGreaterThan(3.7)
    expect(last / first).toBeLessThan(4.4)
    expect(rms(x, Math.round(0.91 * sr), Math.round(1.02 * sr))).toBeGreaterThan(0.03)
  })
})
