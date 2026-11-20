// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './paper-rustle'
import { info } from './paper-rustle'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms, slopeRms } from './measure'

describe('paper-rustle', () => {
  it('paper-rustle passes the common sound checks and renders deterministically', () => {
    expectSound(sound)
  })

  it('paper-rustle stays active across a shuffle and has brief crisp edges over the softer paper body', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const win = Math.round(sr * 0.020)
    const levels: number[] = []
    for (let at = 0; at + win <= x.length; at += win) levels.push(rms(x, at, at + win))
    const loudest = Math.max(...levels)
    expect(levels.filter((v) => v > loudest * 0.16).length).toBeGreaterThan(0.73 * levels.length)
    const bright = (t: number, s: number) => {
      const a = Math.round(t * sr)
      const b = Math.round((t + s) * sr)
      return slopeRms(x, a, b) / rms(x, a, b)
    }
    let crisp = 0
    for (const fraction of [0.13, 0.46, 0.79]) {
      const t = fraction * info.seconds
      if (bright(t + 0.002, 0.009) > 1.16 * bright(t - 0.026, 0.017)) crisp++
    }
    expect(crisp).toBeGreaterThanOrEqual(2)
  })
})
