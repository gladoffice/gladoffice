// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './swish'
import { expectSound } from './expect-sound'
import { rms, slopeRms } from './measure'
import { renderSfx1 } from './render'

describe('swish', () => {
  it('swish passes the common checks and is deterministic', () => {
    expectSound(sound)
  })

  it('swish is a high, quick flex with a front-loaded crest and a thinning tail', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const near = [Math.round(0.040 * sr), Math.round(0.090 * sr)]
    const away = [Math.round(0.155 * sr), Math.round(0.195 * sr)]
    const edge = (a: number, b: number) => sr * slopeRms(x, a, b) / (2 * Math.PI * rms(x, a, b))
    expect(edge(near[0]!, near[1]!)).toBeGreaterThan(4300)
    expect(edge(near[0]!, near[1]!)).toBeGreaterThan(1.08 * edge(away[0]!, away[1]!))
    expect(rms(x, near[0]!, near[1]!)).toBeGreaterThan(3 * rms(x, away[0]!, away[1]!))
  })
})
