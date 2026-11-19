// SPDX-License-Identifier: Apache-2.0
/** A dissonant low string-like cluster swells beneath a single high tremolo thread, then all voices ease into a dark release. */
import type { Random } from '../../synth/prng'
import { buffer, lowpass, mix, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'suspense-sting',
  category: 'music',
  label: 'Suspense',
  file: 'suspensesting.wav',
  seconds: 2.5,
  loop: false,
  tags: ['tension', 'mystery', 'dark', 'drama'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, _rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const frequencies = [117.05, 124.13, 170.7, 239.1]
  const weights = [0.58, 0.43, 0.38, 0.19]
  const rise = (t: number) => {
    const u = t / seconds
    const gather = (0.11 + 0.89 * Math.sin(Math.PI * 0.5 * Math.min(1, u / 0.78)) ** 2) *
      (1 - Math.exp(-t / 0.032))
    const release = u < 0.79 ? 1 : 0.5 + 0.5 * Math.cos(Math.PI * (u - 0.79) / 0.21)
    return gather * release
  }
  for (let k = 0; k < frequencies.length; k++) {
    const motion = (t: number) => frequencies[k]! * (1 + 0.0018 * Math.sin(2 * Math.PI * (2.3 + 0.19 * k) * t + k))
    const bed = tone(out.length, sr, motion, rise, [1, 0.3, 0.16, 0.05])
    mix(out, lowpass(bed, sr, 1050), sr, 0, weights[k]!)
  }
  const tremolo = (t: number) => {
    const bow = 0.2 + 0.8 * (0.5 - 0.5 * Math.cos(2 * Math.PI * 9 * t))
    return rise(t) * bow * (0.45 + 0.55 * t / seconds)
  }
  mix(out, tone(out.length, sr, () => 1178, tremolo, [1, 0.12]), sr, 0, 0.46)
  return out
}
