// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './door-knock'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('door-knock', () => {
  it('door-knock passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('door-knock has three hollow, isolated impact bodies followed by decaying room energy', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const level = (a: number, b: number) => rms(x, Math.round(sr * a), Math.round(sr * b))
    for (const at of [0.009, 0.241, 0.498]) {
      const energy = level(at + 0.002, at + 0.037)
      expect(energy).toBeGreaterThan(3 * level(at + 0.12, at + 0.177))
      const avgHz = slopeRms(x, Math.round((at + 0.015) * sr), Math.round((at + 0.052) * sr)) /
        (2 * Math.PI * level(at + 0.015, at + 0.052)) * sr
      expect(avgHz).toBeGreaterThan(120)
      expect(avgHz).toBeLessThan(680)
    }
    expect(level(0.57, 0.61)).toBeGreaterThan(0.009)
  })
})
