// SPDX-License-Identifier: Apache-2.0
/** A downward scrap of air folds into a soft, muted bin drop with a short hollow second resonance. */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, shape, svf, swell, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'delete',
  category: 'interface',
  label: 'Delete',
  file: 'delete.wav',
  seconds: 0.4,
  loop: false,
  tags: ['trash', 'remove', 'discard', 'bin'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const flight = 0.59 * seconds
  const fall = svf(noise(Math.round(flight * sr), rng), sr, 'band',
    (t) => 410 + 2590 * (1 - t / flight) ** 1.5, 1.15)
  mix(out, shape(fall, sr, swell(flight, 0.69)), sr, 0, 0.85)
  const at = 0.58 * seconds
  const n = Math.round((seconds - at) * sr)
  const body = tone(n, sr, (t) => 194 + 102 * Math.exp(-t / 0.017), hit(0.006, 0.04), [1, 0.19])
  mix(out, body, sr, at, 0.57)
  mix(out, tone(n, sr, () => 433, hit(0.005, 0.029)), sr, at, 0.16)
  return out
}
