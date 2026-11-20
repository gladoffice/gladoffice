// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './swipe'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('swipe', () => {
  it('swipe passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('swipe has one short friction crest with a high-frequency body and no impact tail', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const window = (a: number, b: number) => rms(x, Math.round(a * sr), Math.round(b * sr))
    expect(window(0.047, 0.095)).toBeGreaterThan(2 * window(0.18, 0.23))
    expect(window(0.047, 0.095)).toBeGreaterThan(1.5 * window(0, 0.018))
    const body = x.subarray(Math.round(0.045 * sr), Math.round(0.13 * sr))
    expect(slopeRms(body, 0, body.length) / rms(body)).toBeGreaterThan(0.37)
  })
})
