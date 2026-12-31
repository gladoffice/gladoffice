// SPDX-License-Identifier: Apache-2.0
/** An empty interior: gently coloured continuous air, subdued broad room resonances and a stationary, faint electrical hum with no distinct foreground events. */
import type { Random } from '../../synth/prng'
import { lowpass, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'room-tone-loop',
  category: 'ambience',
  label: 'Room tone',
  file: 'roomtoneloop.wav',
  seconds: 6.0,
  loop: true,
  tags: ['room', 'quiet', 'background', 'loop', 'ambient'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round(sr * (seconds + LOOP_FADE))
  const slow = rng.next() * 2 * Math.PI
  const air = svf(noise(n, rng), sr, 'high', 75, 0.59)
  const bed = lowpass(lowpass(air, sr, 1330), sr, 1850)
  const cavity = svf(air, sr, 'band', 335, 0.85)
  mix(bed, cavity, sr, 0, 0.4)
  shape(bed, sr, (t) => 0.94 + 0.034 * Math.sin((2 * Math.PI * t) / seconds + slow))
  // The 100 Hz electrical line occupies a small fraction of the diffuse field.
  const mains = Math.round(100 * seconds) / seconds
  mix(
    bed,
    tone(
      n,
      sr,
      () => mains,
      () => 0.023,
      [1, 0.32],
    ),
    sr,
  )
  return seamless(bed, sr, seconds)
}
