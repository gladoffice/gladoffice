// SPDX-License-Identifier: Apache-2.0
/**
 * A single high sine fleck for pointer focus. A short raised-cosine entry and a
 * soft exponential release keep it from acquiring a mechanical edge or a second note.
 */
import type { Random } from '../../synth/prng'
import { tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'hover',
  category: 'interface',
  label: 'Hover',
  file: 'hover.wav',
  seconds: 0.08,
  loop: false,
  tags: ['tick', 'tiny', 'menu', 'focus'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, _rng: Random, seconds: number): Signal {
  return tone(Math.round(seconds * sr), sr, () => 1730, t => {
    const attack = Math.min(1, t / (seconds * 0.13))
    const edge = 0.5 - 0.5 * Math.cos(Math.PI * attack)
    return edge * Math.exp(-t / (seconds * 0.21))
  })
}
