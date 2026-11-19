// SPDX-License-Identifier: Apache-2.0
/** Plastic button: a low enclosure snap followed by the lighter rebound of its cap. */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'button-press',
  category: 'interface',
  label: 'Button press',
  file: 'buttonpress.wav',
  seconds: 0.14,
  loop: false,
  tags: ['click', 'press', 'plastic', 'ui'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const n = Math.round(0.065 * sr)
  const press = tone(n, sr, t => 505 + 210 * Math.exp(-t / 0.004), hit(0.001, 0.0095), [1, 0.2])
  const clack = shape(svf(noise(n, rng), sr, 'band', 1650, 0.85), sr, hit(0.0008, 0.0045))
  mix(out, press, sr, 0.002, 0.84)
  mix(out, clack, sr, 0.003, 0.55)
  const releaseAt = 0.061 + 0.002 * rng.next()
  const release = tone(n, sr, t => 835 + 100 * Math.exp(-t / 0.003), hit(0.0013, 0.006), [1, 0.14])
  const brush = shape(svf(noise(n, rng), sr, 'band', 1340), sr, hit(0.001, 0.0075))
  mix(out, release, sr, releaseAt, 0.45)
  return mix(out, brush, sr, releaseAt + 0.001, 0.29)
}
