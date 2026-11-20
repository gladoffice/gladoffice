// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './toggle-on'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('toggle-on', () => {
  it('toggle-on passes common checks and is deterministic', () => {
    expectSound(sound)
  })

  it('toggle-on has two separated clicks, the second higher and brighter', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const segment = (a: number, b: number) => {
      const l = Math.round(a * sr)
      const r = Math.round(b * sr)
      const level = rms(x, l, r)
      return { level, brightness: slopeRms(x, l, r) / level }
    }
    const first = segment(0.003, 0.017)
    const last = segment(0.051, 0.065)
    expect(first.level).toBeGreaterThan(5 * segment(0.032, 0.044).level)
    expect(last.level).toBeGreaterThan(5 * segment(0.032, 0.044).level)
    expect(last.brightness).toBeGreaterThan(1.45 * first.brightness)
  })
})
