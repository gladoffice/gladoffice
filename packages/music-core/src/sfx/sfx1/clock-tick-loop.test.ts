// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './clock-tick-loop'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('clock-tick-loop', () => {
  it('clock-tick-loop passes the common sound checks reproducibly', () => {
    expectSound(sound)
  })

  it('clock-tick-loop has exactly four strong one-second ticks with alternating bright and dark cases', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const level = (a: number, b: number) => rms(x, Math.round(a * sr), Math.round(b * sr))
    const hits: number[] = []
    const shades: number[] = []
    for (let i = 0; i < 399; i++) {
      const from = i / 100
      const to = (i + 1) / 100
      if (level(from, to) > 0.11 && (!hits.length || from - hits[hits.length - 1]! > 0.25)) {
        hits.push(from)
        shades.push(slopeRms(x, Math.round(sr * from), Math.round(sr * (from + 0.024))) /
          level(from, from + 0.024))
      }
    }
    expect(hits).toHaveLength(4)
    for (let i = 1; i < hits.length; i++)
      expect(Math.abs(hits[i]! - hits[i - 1]! - 1)).toBeLessThan(0.03)
    expect(shades[0]!).toBeGreaterThan(shades[1]! * 1.35)
    expect(shades[2]!).toBeGreaterThan(shades[3]! * 1.35)
  })
})
