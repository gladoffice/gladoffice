// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './heartbeat'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('heartbeat', () => {
  it('heartbeat passes the common checks and is deterministic', () => {
    expectSound(sound)
  })

  it('heartbeat has three quieter second pulses at a quarter-second gap and a calm matched beat rate', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const attacks: number[] = []
    const frame = Math.round(0.012 * sr)
    let armed = true
    for (let i = 0; i + frame < x.length; i += frame) {
      const level = rms(x, i, i + frame)
      if (armed && level > 0.10) {
        attacks.push(i / sr)
        armed = false
      } else if (level < 0.028) armed = true
    }
    expect(attacks).toHaveLength(6)
    for (let j = 0; j < 6; j += 2) {
      expect(attacks[j + 1]! - attacks[j]!).toBeGreaterThan(0.22)
      expect(attacks[j + 1]! - attacks[j]!).toBeLessThan(0.31)
      const pulse = (at: number) => rms(x, Math.round(at * sr), Math.round((at + 0.09) * sr))
      expect(pulse(attacks[j]!)).toBeGreaterThan(1.25 * pulse(attacks[j + 1]!))
    }
    expect(120 / (attacks[4]! - attacks[0]!)).toBeCloseTo(70, 0)
  })
})
