// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './riser'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms, slopeRms } from './measure'

describe('riser', () => {
  it('riser passes the common sound checks and renders deterministically', () => {
    expectSound(sound)
  })

  it('riser builds level and bandwidth over three seconds, retains a rising tonal core, and stops at the crest', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const window = (t: number, s: number) => [Math.round(sr * t), Math.round(sr * (t + s))] as const
    const early = window(0.20, 0.20)
    const late = window(2.65, 0.25)
    expect(rms(x, ...late)).toBeGreaterThan(5 * rms(x, ...early))
    expect(slopeRms(x, ...late) / rms(x, ...late)).toBeGreaterThan(2.2 * slopeRms(x, ...early) / rms(x, ...early))
    // Follow the expected swept phase over a short opening window, not a noise-only amplitude rise.
    let re = 0
    let im = 0
    let p = 0
    for (let i = early[0]; i < early[1]; i++) {
      const u = i / sr / 3
      re += x[i]! * Math.cos(p)
      im += x[i]! * Math.sin(p)
      p += 2 * Math.PI * 147 * 2 ** (2.7 * (0.68 * u + 0.32 * u * u)) / sr
    }
    expect(Math.hypot(re, im) / (early[1] - early[0])).toBeGreaterThan(0.25 * rms(x, ...early))
    expect(rms(x, ...window(2.92, 0.04))).toBeGreaterThan(7 * rms(x, ...window(2.996, 0.004)))
  })
})
