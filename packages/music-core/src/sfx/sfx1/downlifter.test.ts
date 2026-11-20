// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './downlifter'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms, slopeRms } from './measure'

describe('downlifter', () => {
  it('downlifter passes the common sound checks and renders deterministically', () => {
    expectSound(sound)
  })

  it('downlifter moves from noisy treble into sustained irregular low rumble rather than just fading', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const a = Math.round(0.08 * sr)
    const b = Math.round(0.30 * sr)
    const c = Math.round(1.60 * sr)
    const d = Math.round(1.84 * sr)
    const first = rms(x, a, b)
    const last = rms(x, c, d)
    expect(slopeRms(x, a, b) / first).toBeGreaterThan(3.8 * slopeRms(x, c, d) / last)
    expect(last).toBeGreaterThan(0.13 * first)
    // No tuned drone in place of the floor: at 35 ms lag its late waveform is weakly correlated.
    let correlation = 0
    const lag = Math.round(0.035 * sr)
    for (let i = c; i < d - lag; i++) correlation += x[i]! * x[i + lag]!
    expect(Math.abs(correlation) / ((d - c - lag) * last * last)).toBeLessThan(0.38)
  })
})
