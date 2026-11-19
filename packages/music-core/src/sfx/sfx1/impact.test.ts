// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './impact'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('impact', () => {
  it('impact passes the common sound checks and is deterministic', () => {
    expectSound(sound)
  })

  it('impact has a sharp opening, then sustained low rumble rather than a second crack', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const J = (t: number) => Math.round(t * sr)
    const tone = (a: number, b: number) => slopeRms(x, J(a), J(b)) / rms(x, J(a), J(b))
    expect(tone(0.004, 0.045)).toBeGreaterThan(2.5 * tone(0.46, 0.75))
    expect(rms(x, J(0.45), J(0.72))).toBeGreaterThan(0.10 * rms(x, J(0.015), J(0.12)))
    expect(rms(x, J(1.25), J(1.55))).toBeLessThan(0.17 * rms(x, J(0.45), J(0.72)))
  })
})
