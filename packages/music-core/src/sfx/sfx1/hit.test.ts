// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './hit'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('hit', () => {
  it('hit passes the common sound checks and is deterministic', () => {
    expectSound(sound)
  })

  it('hit combines an early snap with a decaying lower thump and no sustained tail', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const ix = (t: number) => Math.round(t * sr)
    const brightness = (a: number, b: number) => slopeRms(x, ix(a), ix(b)) / rms(x, ix(a), ix(b))
    expect(brightness(0.002, 0.020)).toBeGreaterThan(1.5 * brightness(0.06, 0.10))
    expect(rms(x, ix(0.22), ix(0.37))).toBeLessThan(0.04 * rms(x, ix(0.012), ix(0.07)))
  })
})
