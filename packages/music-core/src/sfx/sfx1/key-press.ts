// SPDX-License-Identifier: Apache-2.0
/**
 * A single keyboard switch travels down then rebounds. Its rounded body knock is
 * followed by a smaller, brighter contact with a faint textured plastic tail.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'key-press',
  category: 'interface',
  label: 'Key press',
  file: 'keypress.wav',
  seconds: 0.1,
  loop: false,
  tags: ['keyboard', 'key', 'type', 'click'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const n = Math.round(0.055 * sr)
  const down = tone(n, sr, t => 640 + 260 * Math.exp(-t / 0.005), hit(0.0012, 0.0068), [1, 0.23])
  const lift = tone(n, sr, () => 1270, hit(0.0009, 0.0047), [1, 0.11])
  const travel = shape(svf(noise(n, rng), sr, 'band', 1750, 0.75), sr, hit(0.002, 0.0078))
  mix(out, down, sr, seconds * 0.04)
  mix(out, travel, sr, seconds * 0.055, 0.65)
  mix(out, lift, sr, seconds * 0.51, 0.62)
  return out
}
