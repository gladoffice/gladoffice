// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './button-press'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('button-press', () => {
  it('button-press passes common checks and is deterministic', () => {
    expectSound(sound)
  })

  it('button-press has a lighter second impact separated by about 60 milliseconds', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const level = (a: number, b: number) => rms(x, Math.round(a * sr), Math.round(b * sr))
    const press = level(0.002, 0.017)
    const release = level(0.062, 0.077)
    expect(release).toBeGreaterThan(0.23 * press)
    expect(release).toBeLessThan(0.75 * press)
    expect(release).toBeGreaterThan(6 * level(0.04, 0.057))
  })
})
