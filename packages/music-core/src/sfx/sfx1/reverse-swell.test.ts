// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './reverse-swell'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('reverse-swell', () => {
  it('reverse-swell passes the common checks and is deterministic', () => {
    expectSound(sound)
  })

  it('reverse-swell builds a bright metallic wash nearly to the cutoff rather than decaying', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const level = (a: number, b: number) => rms(x, Math.round(a * sr), Math.round(b * sr))
    const start = level(0.04, 0.22)
    const middle = level(0.65, 0.84)
    const late = level(1.35, 1.465)
    expect(middle).toBeGreaterThan(2.5 * start)
    expect(late).toBeGreaterThan(4 * middle)
    expect(slopeRms(x, Math.round(1.35 * sr), Math.round(1.465 * sr)) / late).toBeGreaterThan(0.42)
    expect(level(1.460, 1.472)).toBeGreaterThan(8 * level(1.496, 1.499))
  })
})
