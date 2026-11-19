// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './office-loop'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('office-loop', () => {
  it('office-loop passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('office-loop has a steady mechanical background and several separated clusters of distant keys', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const frame = Math.round(0.014 * sr)
    const highs: number[] = []
    for (let i = 0; i + frame <= x.length; i += frame) highs.push(slopeRms(x, i, i + frame))
    const sorted = [...highs].sort((a, b) => a - b)
    const baseline = sorted[Math.floor(sorted.length * 0.5)]!
    let groups = 0
    let strikes = 0
    let last = -100
    for (let j = 0; j < highs.length; j++) {
      if (highs[j]! > baseline * 1.45) {
        if (j - last > 32) groups++
        if (j - last > 4) strikes++
        last = j
      }
    }
    expect(groups).toBeGreaterThanOrEqual(3)
    expect(strikes).toBeGreaterThanOrEqual(7)
    expect(strikes).toBeLessThan(28)
    expect(rms(x, 0, Math.round(0.5 * sr))).toBeGreaterThan(0.06)
  })
})
