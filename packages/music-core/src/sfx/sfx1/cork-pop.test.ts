// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './cork-pop'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('cork-pop', () => {
  it('cork-pop passes the common sound checks and is deterministic', () => {
    expectSound(sound)
  })

  it('cork-pop changes from an early hollow impulse into a later thinner hiss', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const pos = (n: number) => Math.round(n * sr)
    const sharp = (a: number, b: number) => slopeRms(x, pos(a), pos(b)) / rms(x, pos(a), pos(b))
    expect(sharp(0.11, 0.20)).toBeGreaterThan(2.4 * sharp(0.004, 0.018))
    expect(rms(x, pos(0.004), pos(0.029))).toBeGreaterThan(2.2 * rms(x, pos(0.17), pos(0.24)))
    expect(rms(x, pos(0.13), pos(0.20))).toBeGreaterThan(0.002)
  })
})
