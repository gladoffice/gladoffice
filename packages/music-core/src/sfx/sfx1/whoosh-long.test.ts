// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './whoosh-long'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms, slopeRms } from './measure'

describe('whoosh-long', () => {
  it('whoosh-long passes the common checks reproducibly', () => {
    expectSound(sound)
  })

  it('whoosh-long has a sustained middle and carries the airier color into the departing half', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const level = (a: number, b: number) => rms(x, Math.round(a * sr), Math.round(b * sr))
    const airiness = (a: number, b: number) => slopeRms(x, Math.round(a * sr), Math.round(b * sr)) / level(a, b)
    expect(level(0.5, 0.9)).toBeGreaterThan(2 * level(0.02, 0.14))
    expect(level(0.82, 1.15)).toBeGreaterThan(2 * level(1.45, 1.59))
    expect(airiness(0.94, 1.16)).toBeGreaterThan(1.25 * airiness(0.18, 0.4))
  })
})
