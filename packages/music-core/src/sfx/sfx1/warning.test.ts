// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './warning'
import { info } from './warning'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('warning', () => {
  it('warning passes the common checks at both rates and renders identically', () => {
    expectSound(sound)
  })

  it('warning has identical recurring beeps, separated by a real quiet gap', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const first = Math.round(0.023 * sr)
    const shift = Math.round(0.52 * info.seconds * sr)
    let aa = 0
    let bb = 0
    let ab = 0
    for (let i = first; i < first + Math.round(0.15 * sr); i++) {
      const a = x[i]!
      const b = x[i + shift]!
      aa += a * a
      bb += b * b
      ab += a * b
    }
    expect(ab / Math.sqrt(aa * bb)).toBeGreaterThan(0.995)
    expect(Math.abs(10 * Math.log10(aa / bb))).toBeLessThan(0.12)
    expect(rms(x, Math.round(0.28 * sr), Math.round(0.35 * sr))).toBeLessThan(0.01 * rms(x, first, first + 4000))
  })
})
