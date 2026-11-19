// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './typing'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('typing', () => {
  it('typing passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('typing has many separated attacks at an uneven pace, not a bell finishing the phrase', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const step = Math.round(sr * 0.006)
    const onsets: number[] = []
    let armed = true
    for (let j = 0; j + step <= x.length; j += step) {
      const level = rms(x, j, j + step)
      if (armed && level > 0.08) {
        onsets.push(j / sr)
        armed = false
      } else if (level < 0.015) armed = true
    }
    expect(onsets.length).toBeGreaterThan(12)
    expect(onsets.length).toBeLessThan(25)
    const gaps = onsets.slice(1).map((t, j) => t - onsets[j]!)
    expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(0.06)
    expect(rms(x, x.length - Math.round(sr * 0.045), x.length)).toBeLessThan(0.01)
  })
})
