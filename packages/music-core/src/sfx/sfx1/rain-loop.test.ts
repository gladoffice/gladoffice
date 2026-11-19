// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './rain-loop'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms, slopeRms } from './measure'

describe('rain-loop', () => {
  it('rain-loop passes the common sound checks and renders deterministically', () => {
    expectSound(sound)
  })

  it('rain-loop remains fine and steady without low thunder or a broad storm surge', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const n = Math.round(sr * 0.1)
    const lanes: number[] = []
    let low = 0
    let lowEnergy = 0
    for (let i = 0; i < x.length; i++) {
      low += (1 - Math.exp(-2 * Math.PI * 150 / sr)) * (x[i]! - low)
      lowEnergy += low * low
    }
    for (let i = 0; i + n <= x.length; i += n) lanes.push(rms(x, i, i + n))
    lanes.sort((a, b) => a - b)
    const mid = lanes[Math.floor(lanes.length / 2)]!
    expect(lanes[0]!).toBeGreaterThan(0.73 * mid)
    expect(lanes[lanes.length - 1]!).toBeLessThan(1.34 * mid)
    expect(Math.sqrt(lowEnergy / x.length)).toBeLessThan(0.22 * rms(x))
    expect(slopeRms(x, 0, x.length) / rms(x)).toBeGreaterThan(0.36)
  })
})
