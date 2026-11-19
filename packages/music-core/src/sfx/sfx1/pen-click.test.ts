// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './pen-click'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('pen-click', () => {
  it('pen-click passes the common sound checks reproducibly', () => {
    expectSound(sound)
  })

  it('pen-click has a short plastic attack and a quieter narrow spring ring', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const level = (a: number, b: number) => rms(x, Math.round(a * sr), Math.round(b * sr))
    expect(level(0.003, 0.017)).toBeGreaterThan(4 * level(0.045, 0.068))
    const ringBand = (hz: number) => {
      let re = 0
      let im = 0
      for (let i = Math.round(0.037 * sr); i < 0.084 * sr; i++) {
        re += x[i]! * Math.cos(2 * Math.PI * hz * i / sr)
        im += x[i]! * Math.sin(2 * Math.PI * hz * i / sr)
      }
      return Math.hypot(re, im)
    }
    expect(ringBand(2540)).toBeGreaterThan(7 * ringBand(2150))
  })
})
