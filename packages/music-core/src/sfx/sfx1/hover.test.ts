// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './hover'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('hover', () => {
  it('hover passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('hover has one stable high sine carrier and a quickly fading tail', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const start = Math.round(0.012 * sr)
    const end = Math.round(0.048 * sr)
    let crossings = 0
    for (let i = start + 1; i < end; i++) if (x[i - 1]! < 0 && x[i]! >= 0) crossings++
    const hz = crossings * sr / (end - start)
    expect(hz).toBeGreaterThan(1670)
    expect(hz).toBeLessThan(1800)
    expect(rms(x, start, end)).toBeGreaterThan(5 * rms(x, Math.round(sr * 0.06), x.length))
  })
})
