// SPDX-License-Identifier: Apache-2.0
/** A thin cane tip flick: a descending ribbon of high hiss with a brief flutter as the tip straightens. */
import type { Random } from '../../synth/prng'
import { noise, shape, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'swish',
  category: 'transitions',
  label: 'Swish',
  file: 'swish.wav',
  seconds: 0.25,
  loop: false,
  tags: ['quick', 'thin', 'flick', 'transition'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round(sr * seconds)
  const jitter = 0.97 + 0.06 * rng.next()
  const white = noise(n, rng)
  const thin = svf(white, sr, 'high', 2500)
  const tip = svf(thin, sr, 'band', (t) => {
    const u = t / seconds
    return jitter * (2850 + 4200 * Math.exp(-2.1 * u))
  }, 1.15)
  return shape(tip, sr, (t) => {
    const u = t / seconds
    const a = u / 0.26
    const snap = a * Math.exp(1 - a)
    const flutter = 1 - 0.11 * (1 - Math.cos(2 * Math.PI * 57 * t)) * Math.exp(-4 * u)
    return snap ** 2.6 * (1 - u ** 3) * flutter
  })
}
