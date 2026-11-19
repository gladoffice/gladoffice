// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './zip-away'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('zip-away', () => {
  it('zip-away passes the common checks and is deterministic', () => {
    expectSound(sound)
  })

  it('zip-away accelerates upward before a noisy trailing wake takes over', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const pitch = (a: number, b: number) => {
      const l = Math.round(a * sr)
      const r = Math.round(b * sr)
      let crossings = 0
      for (let i = l + 1; i < r; i++) if (x[i - 1]! < 0 && x[i]! >= 0) crossings++
      return sr * crossings / (r - l)
    }
    const early = pitch(0.043, 0.068)
    const later = pitch(0.221, 0.246)
    expect(early).toBeGreaterThan(560)
    expect(later / early).toBeGreaterThan(1.72)
    const tail = rms(x, Math.round(.392 * sr), Math.round(.446 * sr))
    expect(tail).toBeGreaterThan(0.018)
    const rough = slopeRms(x, Math.round(.392 * sr), Math.round(.446 * sr)) / tail
    expect(rough).toBeGreaterThan(0.42)
  })
})
