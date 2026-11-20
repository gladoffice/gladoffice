// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './whoosh-short'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms, slopeRms } from './measure'

describe('whoosh-short', () => {
  it('whoosh-short passes the common checks reproducibly', () => {
    expectSound(sound)
  })

  it('whoosh-short opens and closes its high band during a single brief pass', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const bright = (a: number, b: number) =>
      slopeRms(x, Math.round(a * sr), Math.round(b * sr)) / rms(x, Math.round(a * sr), Math.round(b * sr))
    expect(bright(0.18, 0.22)).toBeGreaterThan(1.7 * bright(0.045, 0.085))
    expect(bright(0.18, 0.22)).toBeGreaterThan(1.7 * bright(0.32, 0.36))
  })
})
