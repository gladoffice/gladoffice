// SPDX-License-Identifier: Apache-2.0
/**
 * A tight accent: a compact, skin-like pitch bend and a high snappy double strike.
 * All elements die quickly, without a reverberant tail.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'hit',
  category: 'transitions',
  label: 'Hit',
  file: 'hit.wav',
  seconds: 0.5,
  loop: false,
  tags: ['punch', 'accent', 'strike', 'transition'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const n = out.length
  const drum = tone(n, sr, (t) => 105 + 119 * Math.exp(-t / 0.019), hit(0.0014, 0.052), [0.92, 0.41, 0.23])
  const wood = tone(n, sr, () => 412, hit(0.0009, 0.028), [0.66, 0.19])
  mix(out, drum, sr, 0, 0.92)
  mix(out, wood, sr, 0.0035, 0.45)
  const skin = shape(svf(noise(n, rng), sr, 'band', 2180, 1.12), sr, hit(0.0009, 0.011))
  mix(out, skin, sr, 0, 0.77)
  mix(out, skin, sr, 0.0094, 0.28)
  return out
}
