// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './whoosh-deep'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms, slopeRms } from './measure'

describe('whoosh-deep', () => {
  it('whoosh-deep passes the common checks reproducibly', () => {
    expectSound(sound)
  })

  it('whoosh-deep is dominated by low motion and swells in the middle rather than striking at the start', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const a = Math.round(0.32 * sr)
    const b = Math.round(0.66 * sr)
    expect(slopeRms(x, a, b) / rms(x, a, b)).toBeLessThan(0.21)
    expect(rms(x, a, b)).toBeGreaterThan(3 * rms(x, Math.round(0.03 * sr), Math.round(0.16 * sr)))
  })
})
