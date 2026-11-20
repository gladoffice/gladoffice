// SPDX-License-Identifier: Apache-2.0
/**
 * Pen click (SFX1): a ballpoint latch hits hollow plastic; its tiny return spring
 * answers just behind the impact, leaving a brief pair of fine metallic modes.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, partials, shape, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'pen-click',
  category: 'objects',
  label: 'Pen click',
  file: 'penclick.wav',
  seconds: 0.15,
  loop: false,
  tags: ['pen', 'ballpoint', 'click', 'office'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const shell = partials(seconds, sr, 1040, [
    [1, 0.56, 0.011], [1.73, 0.27, 0.009], [3.32, 0.17, 0.005],
  ])
  const snap = svf(noise(out.length, rng), sr, 'band', 3190, 0.74)
  mix(out, shell, sr, 0.003)
  mix(out, shape(snap, sr, hit(0.0014, 0.0068)), sr, 0, 0.77)
  const spring = partials(seconds - 0.013, sr, 2540, [
    [1, 0.145, 0.029], [1.091, 0.066, 0.026], [1.72, 0.052, 0.018],
  ])
  mix(out, spring, sr, 0.013)
  // Plastic compliance rounds only the very highest impact peaks.
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(2.2 * out[i]!)
  return out
}
