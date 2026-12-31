// SPDX-License-Identifier: Apache-2.0
/** Six alternating hard-floor strides: a weighted heel, a lighter toe slap and a slight sole scuff, with small timing and resonant differences from step to step. */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, partials, shape, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'footsteps',
  category: 'people',
  label: 'Footsteps',
  file: 'footsteps.wav',
  seconds: 3.0,
  loop: false,
  tags: ['walk', 'steps', 'shoes', 'floor'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const onsets = [0.004, 0.167, 0.331, 0.507, 0.668, 0.843]
  for (let k = 0; k < onsets.length; k++) {
    const at = seconds * onsets[k]! + rng.next() * 0.007
    const left = (k & 1) === 0
    const f = (left ? 143 : 157) * (0.976 + 0.048 * rng.next())
    const v = (left ? 0.9 : 0.98) * (0.94 + 0.12 * rng.next())
    const heel = partials(0.31, sr, f, [
      [1, 0.55, 0.061],
      [1.88, 0.62, 0.039],
      [3.76, 0.31, 0.022],
    ])
    shape(heel, sr, (t) => 1 - Math.exp(-t / 0.0024))
    const grit = svf(noise(heel.length, rng), sr, 'band', 1170 + 230 * rng.next(), 0.7)
    mix(heel, shape(grit, sr, hit(0.0018, 0.012)), sr, 0, 0.52)
    mix(out, heel, sr, at, v)
    const roll = (left ? 0.112 : 0.127) + 0.014 * rng.next()
    const toe = partials(0.224, sr, f * 1.79, [
      [1, 0.46, 0.03],
      [2.46, 0.18, 0.018],
    ])
    shape(toe, sr, (t) => 1 - Math.exp(-t / 0.003))
    const scuff = svf(noise(toe.length, rng), sr, 'band', left ? 1560 : 1840, 0.88)
    mix(toe, shape(scuff, sr, hit(0.007, 0.018)), sr, 0, 0.48)
    mix(out, toe, sr, at + roll, 0.76 * v)
    mix(out, heel, sr, at + 0.044, 0.09 * v)
  }
  return out
}
