// SPDX-License-Identifier: Apache-2.0
/**
 * Two slow beach swells per cycle. The lower, heavier water leads; a brighter sheet
 * of foam arrives later and trickles away over a quiet but continuous undertow.
 */
import type { Random } from '../../synth/prng'
import { buffer, noise, svf, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'waves-loop',
  category: 'nature',
  label: 'Waves',
  file: 'wavesloop.wav',
  seconds: 8,
  loop: true,
  tags: ['sea', 'ocean', 'beach', 'loop'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds + LOOP_FADE, sr)
  const cycle = (t: number) => 4 * Math.PI * t / seconds
  const incoming = (t: number) => 0.5 + 0.5 * Math.cos(cycle(t) - 1.48)
  const low = svf(noise(out.length, rng), sr, 'low', (t) => 245 + 205 * incoming(t), 0.79)
  const rush = svf(noise(out.length, rng), sr, 'band', (t) => 570 + 690 * incoming(t), 0.76)
  const fizz = svf(noise(out.length, rng), sr, 'band', 3450, 0.76)
  for (let i = 0; i < out.length; i++) {
    const t = i / sr
    const p = cycle(t)
    const swell = incoming(t)
    const breaker = 0.5 + 0.5 * Math.cos(p - 1.94)
    const drain = 0.5 + 0.5 * Math.cos(p - 2.45)
    out[i] = low[i]! * (0.44 + 1.18 * swell) + rush[i]! * (0.12 + 0.73 * breaker ** 1.65)
      + fizz[i]! * (0.035 + 0.31 * drain ** 2.7)
  }
  return seamless(out, sr, seconds)
}
