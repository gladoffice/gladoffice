// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './fire-loop'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('fire-loop', () => {
  it('fire-loop passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('fire-loop keeps a continuous low roar and scattered brief upper-band crackles', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    // A one-pole difference isolates sharp splinters from the constant embers.
    const powers: number[] = []
    const hop = Math.round(sr * 0.008)
    for (let i = 0; i + hop <= x.length; i += hop) {
      let a = 0
      for (let j = i + 1; j < i + hop; j++) a += (x[j]! - x[j - 1]!) ** 2
      powers.push(Math.sqrt(a / hop))
    }
    const sorted = [...powers].sort((a, b) => a - b)
    const mid = sorted[Math.floor(sorted.length / 2)]!
    let bursts = 0
    let last = -100
    for (let j = 0; j < powers.length; j++) {
      if (powers[j]! > 2.05 * mid) {
        if (j - last > 5) bursts++
        last = j
      }
    }
    expect(bursts).toBeGreaterThanOrEqual(4)
    expect(bursts).toBeLessThan(40)
    for (let at = 0; at < x.length; at += Math.round(sr * 0.1)) {
      expect(rms(x, at, Math.min(x.length, at + Math.round(sr * 0.1)))).toBeGreaterThan(0.02)
    }
  })
})
