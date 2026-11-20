// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './zipper'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('zipper', () => {
  it('zipper passes the common checks and is deterministic', () => {
    expectSound(sound)
  })

  it('zipper meshes many teeth with measured gaps shortening over the pull', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const crests: number[] = []
    const frame = Math.round(sr * 0.002)
    let armed = true
    for (let i = 0; i + frame < x.length; i += frame) {
      const level = rms(x, i, i + frame)
      if (armed && level > 0.105) {
        crests.push(i / sr)
        armed = false
      } else if (level < 0.026) armed = true
    }
    expect(crests.length).toBeGreaterThan(21)
    const gaps = crests.slice(1).map((t, i) => t - crests[i]!)
    const mean = (a: number[]) => a.reduce((sum, n) => sum + n, 0) / a.length
    expect(mean(gaps.slice(0, 4))).toBeGreaterThan(1.75 * mean(gaps.slice(-5)))
    expect(mean(gaps.slice(-5))).toBeLessThan(0.022)
  })
})
