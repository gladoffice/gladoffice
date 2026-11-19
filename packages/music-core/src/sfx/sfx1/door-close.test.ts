// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './door-close'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('door-close', () => {
  it('door-close passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('door-close orders air, a strong low seat and a later, much brighter latch', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const a = (s: number, e: number) => rms(x, Math.round(sr * s), Math.round(sr * e))
    const b = (s: number, e: number) => slopeRms(x, Math.round(sr * s), Math.round(sr * e)) / a(s, e)
    expect(a(0.206, 0.333)).toBeGreaterThan(3 * a(0.419, 0.456))
    expect(a(0.483, 0.512)).toBeGreaterThan(3 * a(0.206, 0.333))
    expect(b(0.575, 0.589)).toBeGreaterThan(2.3 * b(0.486, 0.511))
    expect(a(0.576, 0.589)).toBeGreaterThan(1.3 * a(0.552, 0.567))
  })
})
