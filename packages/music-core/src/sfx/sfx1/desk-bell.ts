// SPDX-License-Identifier: Apache-2.0
/**
 * One short plunger impact excites a bright dome. Two very close rim modes beat
 * gently as the high overtones die out; no second strike or sequence follows.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, partials, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'desk-bell',
  category: 'objects',
  label: 'Desk bell',
  file: 'deskbell.wav',
  seconds: 2.0,
  loop: false,
  tags: ['bell', 'service', 'hotel', 'ding'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const bell = partials(seconds - 0.007, sr, 1744, [
    [1, 0.70, 0.49], [1.0039, 0.25, 0.39], [1.59, 0.35, 0.22],
    [2.43, 0.33, 0.115], [3.28, 0.19, 0.065], [4.41, 0.10, 0.035],
  ])
  shape(bell, sr, hit(0.0016, 12))
  const n = Math.round(0.060 * sr)
  const cap = tone(n, sr, () => 530, hit(0.0008, 0.006), [1, 0.2])
  const tap = shape(svf(noise(n, rng), sr, 'band', 2820, 0.85), sr, hit(0.0007, 0.003))
  mix(out, cap, sr, 0.002, 0.36)
  mix(out, tap, sr, 0.0025, 0.41)
  return mix(out, bell, sr, 0.007)
}
