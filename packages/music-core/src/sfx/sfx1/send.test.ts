// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './send'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('send', () => {
  it('send passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('send brightens in flight and resolves into an isolated high tick', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const slice = (a: number, b: number) => x.subarray(Math.round(sr * a), Math.round(sr * b))
    const bright = (a: number, b: number) => slopeRms(x, Math.round(sr * a), Math.round(sr * b)) / rms(slice(a, b))
    expect(bright(0.215, 0.258)).toBeGreaterThan(1.25 * bright(0.065, 0.103))
    expect(rms(slice(0.334, 0.35))).toBeGreaterThan(4 * rms(slice(0.302, 0.326)))
    let up = 0
    const tick = slice(0.334, 0.36)
    for (let i = 1; i < tick.length; i++) if (tick[i - 1]! <= 0 && tick[i]! > 0) up++
    expect(up / 0.026).toBeGreaterThan(1990)
    expect(up / 0.026).toBeLessThan(2290)
  })
})
