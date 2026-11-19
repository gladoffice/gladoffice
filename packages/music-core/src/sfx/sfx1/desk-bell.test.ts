// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './desk-bell'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('desk-bell', () => {
  it('desk-bell passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('desk-bell is struck once and retains the original dome frequency late into the decay', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const r = (a: number, b: number) => rms(x, Math.round(a * sr), Math.round(b * sr))
    expect(r(0.01, 0.085)).toBeGreaterThan(2 * r(0.76, 0.95))
    expect(r(0.93, 1.10)).toBeGreaterThan(0.009)
    for (const at of [0.37, 0.81, 1.19]) {
      const begin = Math.round(at * sr)
      const end = begin + Math.round(0.055 * sr)
      let crossings = 0
      for (let i = begin + 1; i < end; i++) if (x[i - 1]! <= 0 && x[i]! > 0) crossings++
      const hz = crossings * sr / (end - begin)
      expect(hz).toBeGreaterThan(1630)
      expect(hz).toBeLessThan(1880)
    }
  })
})
