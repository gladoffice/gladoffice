// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './birdsong'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('birdsong', () => {
  it('birdsong passes the common sound checks and is deterministic', () => {
    expectSound(sound)
  })

  it('birdsong trades separated high and low whistle registers, with a pulsed trill in the lower reply', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const index = (t: number) => Math.round(t * sr)
    const pitch = (t: number) => {
      const i0 = index(t)
      let n = 0
      for (let i = i0 + 1; i < i0 + index(0.055); i++) if (x[i - 1]! <= 0 && x[i]! > 0) n++
      return n / 0.055
    }
    expect(pitch(0.341)).toBeGreaterThan(1.6 * pitch(0.685))
    expect(pitch(0.118)).toBeGreaterThan(1.20 * pitch(0.685))
    expect(rms(x, index(0.240), index(0.295))).toBeLessThan(0.05 * rms(x, index(0.06), index(0.17)))
    const windows: number[] = []
    for (let t = 0.67; t < 0.83; t += 0.005) windows.push(rms(x, index(t), index(t + 0.005)))
    expect(Math.max(...windows)).toBeGreaterThan(3.4 * Math.min(...windows))
  })
})
