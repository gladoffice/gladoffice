// SPDX-License-Identifier: Apache-2.0
/**
 * A continuous outdoor air bed. Two wide bands share slow periodic gusts and a
 * quieter high veil remains present as they recede. The extra quarter second folds into the start.
 */
import type { Random } from '../../synth/prng'
import { buffer, noise, svf, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'wind-loop',
  category: 'nature',
  label: 'Wind loop',
  file: 'windloop.wav',
  seconds: 8.0,
  loop: true,
  tags: ['wind', 'gusts', 'outdoors', 'loop'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const long = seconds + LOOP_FADE
  const out = buffer(long, sr)
  const phase = 2 * Math.PI * rng.next()
  const gust = (t: number) => {
    const wave = 2 * Math.PI * t / seconds
    return 0.48 + 0.28 * Math.cos(wave + phase) + 0.15 * Math.sin(2 * wave - 0.5) +
      0.06 * Math.cos(3 * wave + 1.2)
  }
  const air = noise(out.length, rng)
  const broad = svf(air, sr, 'low', t => 360 + 490 * gust(t), 0.61)
  const leafless = svf(noise(out.length, rng), sr, 'band', t => 760 + 680 * gust(t), 0.74)
  const veil = svf(air, sr, 'band', 2360, 0.67)
  for (let i = 0; i < out.length; i++) {
    const g = gust(i / sr)
    out[i] = (0.63 + 0.59 * g) * broad[i]! + (0.14 + 0.31 * g) * leafless[i]! +
      (0.055 + 0.035 * g) * veil[i]!
  }
  return seamless(out, sr, seconds)
}
