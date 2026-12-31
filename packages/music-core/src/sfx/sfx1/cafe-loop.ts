// SPDX-License-Identifier: Apache-2.0
/**
 * Café (SFX1): low, unfocused table conversation sits behind intermittent close china
 * and spoon contacts. A seated cup loses its modes quickly; thin metal rings out longer.
 */
import type { Random } from '../../synth/prng'
import { hit, mix, noise, partials, shape, svf, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'cafe-loop',
  category: 'ambience',
  label: 'Café',
  file: 'cafeloop.wav',
  seconds: 8,
  loop: true,
  tags: ['coffee', 'restaurant', 'chatter', 'loop', 'ambient'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round((seconds + LOOP_FADE) * sr)
  const turn = (2 * Math.PI) / seconds
  const phases = Array.from({ length: 3 }, () => rng.next() * 2 * Math.PI)
  const variations = Array.from({ length: 6 }, () => 0.98 + 0.04 * rng.next())
  const out = svf(noise(n, rng), sr, 'low', 490, 0.7)
  shape(out, sr, (t) => 0.35 + 0.05 * Math.sin(2 * turn * t))
  for (let j = 0; j < 3; j++) {
    const p = phases[j]!
    const source = noise(n, rng)
    const chest = svf(
      source,
      sr,
      'band',
      (t) => 460 + j * 115 + 77 * Math.sin((j + 2) * turn * t + p),
      2.7,
    )
    const throat = svf(source, sr, 'band', 1150 + 210 * j, 3.1)
    mix(chest, throat, sr, 0, 0.29)
    shape(
      chest,
      sr,
      (t) =>
        0.24 +
        0.55 *
          (0.5 + 0.5 * Math.cos((3 + j) * turn * t + p)) *
          (0.5 + 0.5 * Math.sin((18 + j * 5) * turn * t + p)),
    )
    mix(out, chest, sr)
  }
  for (const [j, [fraction, china, gain]] of [
    [0.158, 1, 0.47],
    [0.202, 0, 0.27],
    [0.426, 0, 0.36],
    [0.606, 1, 0.56],
    [0.624, 1, 0.2],
    [0.807, 0, 0.31],
  ].entries()) {
    const hz = (china ? 1040 : 2275) * variations[j]!
    const modes: [number, number, number][] = china
      ? [
          [1, 0.63, 0.075],
          [1.63, 0.34, 0.041],
          [2.69, 0.17, 0.03],
        ]
      : [
          [1, 0.57, 0.114],
          [1.54, 0.27, 0.083],
          [2.38, 0.15, 0.041],
        ]
    const ring = partials(0.54, sr, hz, modes)
    const strike = svf(noise(ring.length, rng), sr, 'band', china ? 1050 : 3700, 0.8)
    mix(ring, shape(strike, sr, hit(0.0012, 0.007)), sr, 0, 0.26)
    mix(out, ring, sr, fraction! * seconds, gain!)
  }
  return seamless(out, sr, seconds)
}
