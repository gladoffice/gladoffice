// SPDX-License-Identifier: Apache-2.0
/**
 * Fifteen overlapping string releases climb a two-octave major scale. Pluck position
 * sets each harmonic's strength; the upper partials die first, leaving the body in air.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, partials, shape, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'harp-gliss',
  category: 'music',
  label: 'Harp glissando',
  file: 'harpgliss.wav',
  seconds: 1.6,
  loop: false,
  tags: ['harp', 'dream', 'magic', 'flashback'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const scale = [0, 2, 4, 5, 7, 9, 11]
  for (let j = 0; j <= 14; j++) {
    const step = 12 * Math.floor(j / 7) + scale[j % 7]!
    const f = 311.13 * 2 ** (step / 12)
    const at = seconds * (0.003 + 0.635 * (j / 14) ** 0.91)
    const position = 0.19 + 0.11 * rng.next()
    const modes: [number, number, number][] = []
    for (let k = 1; k <= 7; k++) {
      modes.push([k, Math.sin(Math.PI * position * k) / (k ** 1.63), (0.18 + 0.045 * j / 14) / k ** 0.72])
    }
    const note = partials(seconds - at, sr, f, modes)
    shape(note, sr, hit(0.0018, 6))
    mix(out, note, sr, at, 0.68)
    mix(out, note, sr, at + 0.041, 0.072)
    mix(out, note, sr, at + 0.083, 0.038)
  }
  return out
}
