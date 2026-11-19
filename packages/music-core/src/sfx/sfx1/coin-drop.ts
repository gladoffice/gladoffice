// SPDX-License-Identifier: Apache-2.0
/**
 * A disk descends in shortening bounces against a tabletop, then tips onto its rim.
 * Closely spaced, diminishing edge contacts become a spinning rattle.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, partials, shape, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'coin-drop',
  category: 'objects',
  label: 'Coin drop',
  file: 'coindrop.wav',
  seconds: 1.4,
  loop: false,
  tags: ['money', 'coin', 'metal', 'table'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const strike = (at: number, strength: number, rim: boolean) => {
    const f = 1605 * (0.98 + 0.04 * rng.next())
    const tail = rim ? 0.060 : 0.19
    const disk = partials(tail, sr, f, [
      [1, 0.61, rim ? 0.009 : 0.027], [1.79, 0.41, rim ? 0.008 : 0.019],
      [3.03, 0.27, 0.009], [4.38, 0.11, 0.005],
    ])
    shape(disk, sr, hit(0.0008, 8))
    mix(out, disk, sr, at, strength)
    if (!rim) {
      const table = tone(Math.round(sr * 0.09), sr, t => 368 + 46 * Math.exp(-t / 0.011),
        hit(0.001, 0.014), [1, 0.21])
      mix(out, table, sr, at, 0.46 * strength)
    }
  }
  for (const [j, place] of [0.006, 0.196, 0.327, 0.426, 0.502].entries()) {
    strike(seconds * place, 0.91 * 0.88 ** j, false)
  }
  let at = seconds * 0.56
  let count = 0
  while (at < 0.93 * seconds) {
    const progress = (at / seconds - 0.56) / 0.37
    strike(at, (0.42 - 0.32 * progress) * (count % 2 ? 0.82 : 1), true)
    at += seconds * (0.054 - 0.041 * progress)
    count++
  }
  return out
}
