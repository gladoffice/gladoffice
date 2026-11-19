// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './fail-sting'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('fail-sting', () => {
  it('fail-sting passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('fail-sting falls through three distinct attacks and keeps falling with vibrato on the long fourth note', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const pitch = (start: number, span: number) => {
      // Interpolate rising zero crossings; the round brass spectrum has one per cycle.
      const hits: number[] = []
      const end = Math.round((start + span) * sr)
      for (let j = Math.round(start * sr); j < end; j++) {
        if (x[j - 1]! < 0 && x[j]! >= 0) hits.push(j - x[j]! / (x[j]! - x[j - 1]!))
      }
      return (hits.length - 1) * sr / (hits[hits.length - 1]! - hits[0]!)
    }
    const pitches = [0.06, 0.29, 0.56, 0.86, 1.55].map((t) => pitch(t, 0.054))
    for (let k = 1; k < pitches.length; k++) expect(pitches[k - 1]!).toBeGreaterThan(1.075 * pitches[k]!)
    // 5.6 Hz vibrato reverses the downward movement locally in the final long stroke.
    expect(pitch(1.15, 0.025)).toBeGreaterThan(1.01 * pitch(1.08, 0.025))
    expect(rms(x, Math.round(1.28 * sr), Math.round(1.50 * sr))).toBeGreaterThan(0.035)
  })
})
