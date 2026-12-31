// SPDX-License-Identifier: Apache-2.0
/** Two glass rims meet once: two slightly different bright, inharmonic sets ring from the same light contact. */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, partials, shape, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'glass-clink',
  category: 'kitchen',
  label: 'Glass clink',
  file: 'glassclink.wav',
  seconds: 1.2,
  loop: false,
  tags: ['glass', 'toast', 'cheers', 'drink'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const f = 1770 + 18 * rng.next()
  const first = partials(seconds, sr, f, [
    [1, 1, 0.285],
    [2.46, 0.29, 0.139],
    [3.68, 0.115, 0.08],
    [4.75, 0.045, 0.042],
  ])
  const second = partials(seconds, sr, f * 1.052, [
    [1, 0.64, 0.35],
    [2.59, 0.15, 0.116],
    [3.83, 0.066, 0.069],
  ])
  const edge = shape(
    svf(noise(Math.round(0.018 * sr), rng), sr, 'band', 5100, 1.6),
    sr,
    hit(0.00055, 0.0018),
  )
  mix(out, first, sr, 0.0022)
  mix(out, second, sr, 0.0032)
  return mix(out, edge, sr, 0.0011, 0.45)
}
