// SPDX-License-Identifier: Apache-2.0
/**
 * A pressure plug releases a hollow bottle resonance; air rush follows the strike.
 * The broad hiss rises after the cavity attack and decays without a second pop.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'cork-pop',
  category: 'kitchen',
  label: 'Cork pop',
  file: 'corkpop.wav',
  seconds: 0.5,
  loop: false,
  tags: ['bottle', 'champagne', 'celebrate', 'open'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const n = out.length
  const throat = 347 + 30 * rng.next()
  const cavity = tone(
    n,
    sr,
    (t) => throat + 336 * Math.exp(-t / 0.009),
    hit(0.0022, 0.025),
    [1, 0.13, 0.17],
  )
  mix(out, cavity, sr, 0, 0.99)
  const hollow = tone(n, sr, (t) => 214 + 15 * Math.exp(-t / 0.028), hit(0.005, 0.037))
  mix(out, hollow, sr, 0.001, 0.59)
  const turbulence = svf(noise(n, rng), sr, 'band', (t) => 1780 + 1650 * Math.exp(-t / 0.139), 0.78)
  shape(turbulence, sr, (t) => (1 - Math.exp(-t / 0.029)) * Math.exp(-t / 0.077))
  mix(out, turbulence, sr, 0.0135, 0.39)
  return out
}
