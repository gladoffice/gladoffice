// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './delete'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('delete', () => {
  it('delete passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('delete has falling air followed by a renewed, darker landing rather than a lone sweep', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const slice = (a: number, b: number) => x.subarray(Math.round(sr * a), Math.round(sr * b))
    const bright = (a: number, b: number) => slopeRms(x, Math.round(sr * a), Math.round(sr * b)) / rms(slice(a, b))
    expect(bright(0.036, 0.082)).toBeGreaterThan(2.5 * bright(0.25, 0.29))
    expect(rms(slice(0.235, 0.267))).toBeGreaterThan(3 * rms(slice(0.202, 0.226)))
    expect(rms(slice(0.235, 0.267))).toBeGreaterThan(2 * rms(slice(0.329, 0.365)))
  })
})
