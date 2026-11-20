// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './wind-loop'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('wind-loop', () => {
  it('wind-loop passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('wind-loop keeps air present between slow, moderate gusts', () => {
    const sr = 22_050
    const x = renderSfx1(sound, sr)
    const span = Math.round(0.25 * sr)
    const levels: number[] = []
    for (let j = 0; j + span <= x.length; j += span) levels.push(rms(x, j, j + span))
    const ratio = Math.max(...levels) / Math.min(...levels)
    expect(ratio).toBeGreaterThan(1.45)
    expect(ratio).toBeLessThan(4.5)
    for (let j = 1; j < levels.length; j++) {
      expect(Math.max(levels[j]! / levels[j - 1]!, levels[j - 1]! / levels[j]!)).toBeLessThan(1.45)
    }
  })
})
