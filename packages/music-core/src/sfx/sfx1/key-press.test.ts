// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './key-press'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('key-press', () => {
  it('key-press passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('key-press has two contacts separated by a deep valley, with a lighter second contact', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const part = (a: number, b: number) => rms(x, Math.round(sr * a), Math.round(sr * b))
    const down = part(0.004, 0.019)
    const valley = part(0.032, 0.048)
    const lift = part(0.051, 0.066)
    expect(down).toBeGreaterThan(1.2 * lift)
    expect(lift).toBeGreaterThan(7 * valley)
  })
})
