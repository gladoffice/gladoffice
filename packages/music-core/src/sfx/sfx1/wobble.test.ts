// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './wobble'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('wobble', () => {
  it('wobble passes the common checks and is deterministic', () => {
    expectSound(sound)
  })

  it('wobble has successively further-apart, smaller bends on its low voice', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    const turns: { at: number; hz: number }[] = []
    let previous = 0
    let prevHz = 0
    let rising = false
    for (let i = 1; i < x.length; i++) {
      if (x[i - 1]! >= 0 || x[i]! < 0) continue
      const at = i - x[i]! / (x[i]! - x[i - 1]!)
      const hz = sr / (at - previous)
      if (at > 0.014 * sr && rising && hz <= prevHz) turns.push({ at: previous / sr, hz: prevHz })
      rising = hz > prevHz
      previous = at
      prevHz = hz
    }
    const peaks = turns.filter(p => p.at < 0.92 && p.hz > 180)
    expect(peaks.length).toBeGreaterThanOrEqual(5)
    const last = peaks.length - 1
    expect(peaks[last]!.at - peaks[last - 1]!.at).toBeGreaterThan(1.65 * (peaks[1]!.at - peaks[0]!.at))
    expect(peaks[0]!.hz - peaks[last]!.hz).toBeGreaterThan(18)
    expect(rms(x, 4000, 9400)).toBeGreaterThan(5 * rms(x, 34000, 41100))
  })
})
