// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './page-flip'
import { info } from './page-flip'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms, slopeRms } from './measure'

describe('page-flip', () => {
  it('page-flip passes the common sound checks and renders deterministically', () => {
    expectSound(sound)
  })

  it('page-flip is a single airy turn followed by a distinct bassier landing, not a long slide', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const timing = info.seconds / 0.5
    const bounds = (a: number, b: number) => [Math.round(a * sr * timing), Math.round(b * sr * timing)] as const
    const air = bounds(0.065, 0.170)
    const landing = bounds(0.259, 0.299)
    const gap = rms(x, ...bounds(0.225, 0.25))
    const hiss = rms(x, ...air)
    const slap = rms(x, ...landing)
    expect(hiss).toBeGreaterThan(12 * gap)
    expect(slap).toBeGreaterThan(12 * gap)
    expect(slopeRms(x, ...air) / hiss).toBeGreaterThan(2 * slopeRms(x, ...landing) / slap)
    expect(rms(x, ...bounds(0.43, 0.49))).toBeLessThan(slap / 35)
    expect(info.seconds * 2).toBeCloseTo(1.27, 3)
  })
})
