// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { svf, type Signal } from '../dsp'
import * as sound from './crowd-loop'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('crowd-loop', () => {
  it('crowd-loop is deterministic and passes all common and seam checks', () => {
    expectSound(sound)
  })

  it('crowd-loop has a shifting balance of two speech bands rather than steady broadband hiss', () => {
    const sr = 44_100
    const x = Float64Array.from(renderSfx1(sound, sr))
    const level = (z: Signal, a: number, b: number) => rms(z, Math.round(sr * a), Math.round(sr * b))
    const chest = svf(x, sr, 'band', 470, 3)
    const mouth = svf(x, sr, 'band', 1510, 4.2)
    const hiss = svf(x, sr, 'high', 4800)
    const balance: number[] = []
    const levels: number[] = []
    for (let t = 0.35; t < 7.7; t += 0.1) {
      balance.push(level(mouth, t, t + 0.09) / level(chest, t, t + 0.09))
      levels.push(level(x, t, t + 0.09))
    }
    expect(rms(chest)).toBeGreaterThan(2 * rms(hiss))
    expect(rms(mouth)).toBeGreaterThan(1.4 * rms(hiss))
    expect(Math.max(...balance)).toBeGreaterThan(1.6 * Math.min(...balance))
    expect(Math.max(...levels)).toBeGreaterThan(1.9 * Math.min(...levels))
  })
})
