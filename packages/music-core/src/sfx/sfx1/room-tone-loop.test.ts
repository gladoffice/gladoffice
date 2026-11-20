// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './room-tone-loop'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('room-tone-loop', () => {
  it('room-tone-loop passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('room-tone-loop is level and eventless with a measurable faint narrow hum against coloured air', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const widths = Math.round(0.1 * sr)
    const bins: number[] = []
    for (let i = 0; i + widths <= x.length; i += widths) bins.push(rms(x, i, i + widths))
    expect(Math.max(...bins) / Math.min(...bins)).toBeLessThan(1.74)
    const line = (hz: number) => {
      let a = 0
      let b = 0
      for (let j = 0; j < x.length; j++) {
        const p = 2 * Math.PI * hz * j / sr
        a += x[j]! * Math.cos(p)
        b += x[j]! * Math.sin(p)
      }
      return 2 * Math.hypot(a, b) / x.length
    }
    expect(line(100)).toBeGreaterThan(3.5 * (line(95) + line(105)) / 2)
    expect(line(100)).toBeLessThan(0.38 * rms(x))
  })
})
