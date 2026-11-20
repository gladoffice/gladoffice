// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './waves-loop'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms, slopeRms } from './measure'

describe('waves-loop', () => {
  it('waves-loop passes the common sound checks and renders deterministically', () => {
    expectSound(sound)
  })

  it('waves-loop has two broad incoming swells with audible foam after both crests and no silent trough', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const w = (a: number, b: number) => [Math.round(a * sr), Math.round(b * sr)] as const
    const near = (a: number, b: number) => rms(x, ...w(a, b))
    const bright = (a: number, b: number) => slopeRms(x, ...w(a, b)) / near(a, b)
    for (const k of [0, 4]) {
      expect(near(k + 0.94, k + 1.55)).toBeGreaterThan(2.7 * near(k + 2.93, k + 3.43))
      expect(bright(k + 1.38, k + 1.88)).toBeGreaterThan(1.2 * bright(k + 0.04, k + 0.40))
      expect(near(k + 2.93, k + 3.43)).toBeGreaterThan(0.11 * near(k + 0.94, k + 1.55))
    }
  })
})
