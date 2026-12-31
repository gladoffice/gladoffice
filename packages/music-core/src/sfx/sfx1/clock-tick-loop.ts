// SPDX-License-Identifier: Apache-2.0
/**
 * Clock ticking (SFX1): four escapement strokes, exactly a second apart. The two pallet
 * faces excite alternating high and low case resonances over a quiet gear-movement floor.
 */
import type { Random } from '../../synth/prng'
import { hit, mix, noise, partials, shape, svf, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'clock-tick-loop',
  category: 'home',
  label: 'Clock ticking',
  file: 'clocktickloop.wav',
  seconds: 4,
  loop: true,
  tags: ['clock', 'time', 'tick', 'wait'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round(sr * (seconds + LOOP_FADE))
  const out = svf(noise(n, rng), sr, 'low', 795, 0.71)
  shape(out, sr, (t) => 0.092 * (1 + 0.11 * Math.sin(2 * Math.PI * t)))
  const grain = svf(noise(n, rng), sr, 'band', 1680, 1.15)
  mix(out, grain, sr, 0, 0.037)
  for (let j = 0; j < Math.floor(seconds); j++) {
    const tick = j % 2 === 0
    const at = j + 0.65
    const f = tick ? 1630 : 980
    const bell = partials(0.5, sr, f, [
      [1, 0.49, 0.021],
      [1.73, 0.23, 0.013],
      [2.12, 0.078, 0.012],
      [0.46, 0.063, 0.079],
    ])
    const tap = svf(noise(bell.length, rng), sr, 'band', tick ? 3500 : 2420, 0.9)
    mix(bell, shape(tap, sr, hit(0.001, 0.0075)), sr, 0, 0.44)
    mix(out, bell, sr, at, tick ? 0.88 : 1)
  }
  return seamless(out, sr, seconds)
}
