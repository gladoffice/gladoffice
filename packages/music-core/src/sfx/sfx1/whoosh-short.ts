// SPDX-License-Identifier: Apache-2.0
/**
 * Short whoosh: a swift, asymmetric band-noise flyby. A compact high-frequency throat
 * flashes past, then a softer independent turbulent eddy folds into its wake.
 */
import type { Random } from '../../synth/prng'
import { noise, shape, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'whoosh-short',
  category: 'transitions',
  label: 'Short whoosh',
  file: 'whooshshort.wav',
  seconds: 0.4,
  loop: false,
  tags: ['swish', 'fast', 'transition', 'air'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round(sr * seconds)
  const closest = (t: number) => {
    const u = t / seconds - 0.50
    return 1 / (1 + (u / (u < 0 ? 0.18 : 0.12)) ** 2)
  }
  const stream = svf(noise(n, rng), sr, 'band', (t) => 530 + 4250 * closest(t) ** 2, 1.15)
  const eddy = svf(noise(n, rng), sr, 'band', (t) => 430 + 720 * closest(t), 0.8)
  for (let i = 0; i < n; i++) {
    const u = i / n
    stream[i] = 0.78 * stream[i]! + 0.32 * u * eddy[i]!
  }
  return shape(stream, sr, (t) => Math.sin(Math.PI * t / seconds) ** 0.8 * closest(t))
}
