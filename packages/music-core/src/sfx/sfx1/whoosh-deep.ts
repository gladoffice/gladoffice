// SPDX-License-Identifier: Apache-2.0
/**
 * Deep whoosh: a low, broadband pressure front passes a higher, audible lip of air.
 * A subdued descending oscillator supplies body underneath two independently swept noise bands.
 */
import type { Random } from '../../synth/prng'
import { noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'whoosh-deep',
  category: 'transitions',
  label: 'Deep whoosh',
  file: 'whooshdeep.wav',
  seconds: 1.0,
  loop: false,
  tags: ['low', 'heavy', 'transition', 'pass by'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round(sr * seconds)
  const front = (u: number) => Math.exp(-((u - 0.49) ** 2) / 0.056)
  const pressure = svf(noise(n, rng), sr, 'band', (t) => 73 + 150 * front(t / seconds), 0.78)
  const lip = svf(noise(n, rng), sr, 'band', (t) => 210 + 430 * front(t / seconds), 1.0)
  const body = tone(n, sr, (t) => 64 + 40 / (1 + Math.exp(11 * (t / seconds - 0.51))),
    () => 0.068, [1, 0.40, 0.19, 0.10])
  for (let i = 0; i < n; i++) {
    pressure[i] = 1.18 * pressure[i]! + 0.38 * lip[i]! + body[i]!
  }
  return shape(pressure, sr, (t) => {
    const u = t / seconds
    return Math.sin(Math.PI * u) ** 1.05 * (0.25 + 0.75 * front(u))
  })
}
