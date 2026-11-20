// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './level-up'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('level-up', () => {
  it('level-up passes the common sound checks and renders the same every time', () => {
    expectSound(sound)
  })

  it('level-up climbs five distinct pulse pitches and keeps its top note singing after the run', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const notes = [349.23, 440, 523.25, 659.25, 880]
    const starts = [0.018, 0.121, 0.209, 0.301, 0.61]
    // A short lock-in detector must prefer the intended fundamental to each neighbour.
    for (let k = 0; k < notes.length; k++) {
      const at = Math.round(starts[k]! * sr)
      const n = Math.round(0.048 * sr)
      const energy = (hz: number) => {
        let c = 0
        let s = 0
        for (let j = 0; j < n; j++) {
          const a = (j * hz * 2 * Math.PI) / sr
          const v = x[at + j]! * (1 - Math.cos(2 * Math.PI * j / n))
          c += v * Math.cos(a)
          s += v * Math.sin(a)
        }
        return Math.hypot(c, s)
      }
      expect(energy(notes[k]!)).toBeGreaterThan(4 * energy(notes[(k + 1) % notes.length]!))
    }
    expect(rms(x, Math.round(0.60 * sr), Math.round(0.74 * sr))).toBeGreaterThan(0.025)
  })
})
