// SPDX-License-Identifier: Apache-2.0
/**
 * A striker sounds two bars: the longer doorway tone follows the brighter ding
 * a major third below. Sparse upper bending modes decay faster than each bar.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, partials, shape, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'doorbell',
  category: 'home',
  label: 'Doorbell',
  file: 'doorbell.wav',
  seconds: 2.0,
  loop: false,
  tags: ['door', 'ding-dong', 'visitor', 'home'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, _rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const at = [0.005, seconds * 0.305]
  const high = 880
  for (const [j, start] of at.entries()) {
    const f = j === 0 ? high : high / 2 ** (4 / 12)
    const bar = partials(seconds - start, sr, f, [
      [1, 0.9, j === 0 ? 0.215 : 0.31],
      [2.756, 0.28, 0.11],
      [5.406, 0.11, 0.046],
      [7.82, 0.045, 0.023],
    ])
    shape(bar, sr, hit(0.0033, 10))
    mix(out, bar, sr, start, j === 0 ? 0.91 : 1)
    mix(out, bar, sr, start + 0.032, 0.045)
  }
  return out
}
