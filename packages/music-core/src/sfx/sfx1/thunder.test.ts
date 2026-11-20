// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './thunder'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('thunder', () => {
  it('thunder passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('thunder starts with a bright crack and maintains a rolling body well afterwards', () => {
    const sr = 22_050
    const x = renderSfx1(sound, sr)
    const brightness = (a: number, b: number) => {
      const l = Math.round(a * sr)
      const h = Math.round(b * sr)
      let q = 0
      for (let i = l + 1; i < h; i++) q += (x[i]! - x[i - 1]!) ** 2
      return Math.sqrt(q / (h - l - 1)) / rms(x, l, h)
    }
    expect(brightness(0.012, 0.08)).toBeGreaterThan(4 * brightness(0.55, 1.25))
    expect(rms(x, Math.round(1.85 * sr), Math.round(2.25 * sr))).toBeGreaterThan(0.009)
  })
})
