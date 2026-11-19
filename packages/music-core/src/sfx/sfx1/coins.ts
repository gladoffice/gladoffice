// SPDX-License-Identifier: Apache-2.0
/**
 * A shaken handful makes irregular, overlapping pairs of small metal clinks.
 * Several untuned disk sizes answer each other in three short handful movements.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, partials, shape, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'coins',
  category: 'objects',
  label: 'Coins',
  file: 'coins.wav',
  seconds: 1.0,
  loop: false,
  tags: ['money', 'jingle', 'pocket', 'cash'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const sizes = [1377, 1787, 2173, 2553, 2841]
  for (const [g, when] of [0.008, 0.325, 0.65].entries()) {
    let t = when * seconds
    for (let k = 0; k < 6 + g; k++) {
      const f = sizes[Math.floor(rng.next() * sizes.length)]! * (0.979 + 0.042 * rng.next())
      const strength = 0.32 + rng.next() * 0.51
      const note = partials(0.125, sr, f, [
        [1, 0.81, 0.023 + rng.next() * 0.011], [1.56, 0.40, 0.017],
        [2.49, 0.30, 0.009], [3.21, 0.10, 0.007],
      ])
      shape(note, sr, hit(0.0011, 10))
      mix(out, note, sr, t, strength)
      const mate = partials(0.078, sr, f * (0.64 + 0.12 * rng.next()), [
        [1, 0.66, 0.015], [1.88, 0.31, 0.012],
      ])
      mix(out, mate, sr, t + 0.005 + rng.next() * 0.006, strength * 0.34)
      t += (0.020 + 0.021 * rng.next()) * seconds
    }
  }
  return out
}
