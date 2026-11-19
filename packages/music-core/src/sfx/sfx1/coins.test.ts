// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './coins'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('coins', () => {
  it('coins passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('coins repeatedly jostles in three separate runs, rather than making one ringing pickup', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const r = (a: number, b: number) => rms(x, Math.round(a * sr), Math.round(b * sr))
    for (const [start, stop] of [[0, 0.22], [0.32, 0.55], [0.645, 0.91]] as [number, number][]) {
      let rises = 0
      for (let t = start + 0.008; t < stop; t += 0.008) {
        if (r(t, t + 0.008) > 1.40 * r(t - 0.008, t)) rises++
      }
      expect(rises).toBeGreaterThanOrEqual(3)
    }
    expect(r(0.65, 0.81)).toBeGreaterThan(3 * r(0.60, 0.635))
  })
})
