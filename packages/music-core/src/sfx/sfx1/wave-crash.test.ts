// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './wave-crash'
import { expectSound } from './expect-sound'
import { renderSfx1 } from './render'
import { rms, slopeRms } from './measure'

describe('wave-crash', () => {
  it('wave-crash passes the common sound checks and renders deterministically', () => {
    expectSound(sound)
  })

  it('wave-crash gathers, breaks once, and leaves a quieter brighter foam tail', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const level = (a: number, b: number) => rms(x, Math.round(a * sr), Math.round(b * sr))
    const bright = (a: number, b: number) => slopeRms(x, Math.round(a * sr), Math.round(b * sr)) / level(a, b)
    const early = level(0.20, 0.48)
    const crest = level(1.16, 1.45)
    const trail = level(2.43, 2.92)
    expect(crest).toBeGreaterThan(4.3 * early)
    expect(crest).toBeGreaterThan(3.3 * trail)
    expect(trail).toBeGreaterThan(0.025 * crest)
    expect(bright(2.43, 2.92)).toBeGreaterThan(1.8 * bright(0.52, 0.84))
    const boxes: number[] = []
    for (let t = 0; t <= 3.3; t += 0.1) boxes.push(level(t, t + 0.1))
    const top = boxes.indexOf(Math.max(...boxes)) / 10
    expect(top).toBeGreaterThan(1.0)
    expect(top).toBeLessThan(1.6)
  })
})
