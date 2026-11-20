// SPDX-License-Identifier: Apache-2.0
/** A quick getaway: an accelerating upward whistle zips out, leaving just a narrow fan of air in its wake. */
import type { Random } from '../../synth/prng'
import { mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'zip-away',
  category: 'cartoon',
  label: 'Zip away',
  file: 'zipaway.wav',
  seconds: 0.5,
  loop: false,
  tags: ['run', 'dash', 'fast', 'exit'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round(seconds * sr)
  const lift = 0.987 + 0.026 * rng.next()
  const zip = tone(n, sr, (t) => {
    const u = t / seconds
    return lift * (590 + 2300 * u ** 1.7)
  }, (t) => {
    const u = t / seconds
    const run = 1 - Math.exp(-t / 0.018)
    const flyOut = 1 / (1 + Math.exp(34 * (u - 0.67)))
    return (0.42 + 0.46 * Math.sin(Math.PI * u)) * run * flyOut
  }, [1, 0.095])
  const wake = svf(noise(n, rng), sr, 'band', (t) => {
    const u = t / seconds
    return 2600 + 2950 * Math.sin(Math.PI * u) ** 2
  }, 0.88)
  shape(wake, sr, (t) => {
    const u = t / seconds
    return 0.75 * Math.sin(Math.PI * u ** 1.7) ** 1.4
  })
  return mix(zip, wake, sr)
}
