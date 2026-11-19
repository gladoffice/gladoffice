// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { svf, type Signal } from '../dsp'
import * as sound from './cafe-loop'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('cafe-loop', () => {
  it('cafe-loop is deterministic and passes all common and seam checks', () => {
    expectSound(sound)
  })

  it('cafe-loop places distinct high spoon taps and lower cup taps over an uninterrupted murmur', () => {
    const sr = 44_100
    const x = Float64Array.from(renderSfx1(sound, sr))
    const level = (z: Signal, a: number, b: number) => rms(z, Math.round(sr * a), Math.round(sr * b))
    const metal = svf(x, sr, 'band', 2280, 16)
    const china = svf(x, sr, 'band', 1050, 12)
    const events: [number, Signal][] = [[1.264, china], [1.616, metal], [3.408, metal],
      [4.848, china], [6.456, metal]]
    for (const [t, material] of events)
      expect(level(material, t, t + 0.08)).toBeGreaterThan(5 * level(material, t - 0.15, t - 0.05))
    for (const at of [0.35, 2.52, 5.62, 7.17])
      expect(level(x, at, at + 0.18)).toBeGreaterThan(0.012)
  })
})
