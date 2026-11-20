// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './scribble'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('scribble', () => {
  it('scribble passes the common sound checks reproducibly', () => {
    expectSound(sound)
  })

  it('scribble shows repeated lifts in the writing pressure, with varying lengths and weights', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const level = (a: number, b: number) => rms(x, Math.round(a * sr), Math.round(b * sr))
    // Find genuine stroke tops separated by returning below a low-pressure threshold.
    let lifted = true
    let top = 0
    const centres: number[] = []
    const peaks: number[] = []
    for (let i = 0; i < 137; i++) {
      const lev = level(i / 100, (i + 2) / 100)
      if (lev < 0.043) lifted = true
      if (lev > 0.075 && lifted) {
        lifted = false
        centres.push(i / 100)
        peaks.push(lev)
      }
      if (!lifted && peaks.length) {
        top = Math.max(lev, peaks[peaks.length - 1]!)
        peaks[peaks.length - 1] = top
      }
    }
    expect(centres.length).toBeGreaterThanOrEqual(7)
    expect(Math.max(...peaks)).toBeGreaterThan(1.22 * Math.min(...peaks))
    const intervals = centres.slice(1).map((t, i) => t - centres[i]!)
    expect(Math.max(...intervals)).toBeGreaterThan(1.25 * Math.min(...intervals))
  })
})
