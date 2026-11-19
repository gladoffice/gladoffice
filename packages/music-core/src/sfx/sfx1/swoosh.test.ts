// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import * as sound from './swoosh'
import { expectSound } from './expect-sound'
import { rms } from './measure'
import { renderSfx1 } from './render'

describe('swoosh', () => {
  it('swoosh passes the common checks and is deterministic', () => {
    expectSound(sound)
  })

  it('swoosh has a coherent pitched whistle edging downward on its way past', () => {
    const sr = 44_100
    const x = renderSfx1(sound, sr)
    // Fit short sinusoids without prior knowledge of the exact oscillator phase.
    const fit = (time: number) => {
      const start = Math.round(time * sr)
      const samples = Math.round(0.015 * sr)
      const level = rms(x, start, start + samples)
      let best = 0
      let frequency = 0
      for (let hz = 640; hz <= 1480; hz += 12) {
        let re = 0
        let im = 0
        for (let j = 0; j < samples; j++) {
          const phase = 2 * Math.PI * hz * j / sr
          re += x[start + j]! * Math.cos(phase)
          im += x[start + j]! * Math.sin(phase)
        }
        const fraction = 2 * (re * re + im * im) / (level * samples) ** 2
        if (fraction > best) {
          best = fraction
          frequency = hz
        }
      }
      return { best, frequency }
    }
    const near = fit(0.150)
    const away = fit(0.343)
    expect(near.best).toBeGreaterThan(0.17)
    expect(away.best).toBeGreaterThan(0.17)
    expect(near.frequency / away.frequency).toBeGreaterThan(1.42)
    expect(rms(x, 9500, 13000)).toBeGreaterThan(4 * rms(x, 0, 1700))
  })
})
