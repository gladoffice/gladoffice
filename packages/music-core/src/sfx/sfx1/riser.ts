// SPDX-License-Identifier: Apache-2.0
/**
 * An opening band of seeded air grows over two close rising pitches. The air and
 * tonal core build together, then release within the short edge at the summit.
 */
import type { Random } from '../../synth/prng'
import { buffer, noise, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'riser',
  category: 'transitions',
  label: 'Riser',
  file: 'riser.wav',
  seconds: 3,
  loop: false,
  tags: ['build-up', 'tension', 'sweep', 'cinematic'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const air = svf(noise(out.length, rng), sr, 'band', (t) => 380 * 2 ** (3.68 * t / seconds), 0.84)
  let p = 0
  let q = 0.4
  for (let i = 0; i < out.length; i++) {
    const t = i / sr
    const u = t / seconds
    const f = 147 * 2 ** (2.7 * (0.68 * u + 0.32 * u * u))
    const body = 0.40 * Math.sin(p) + 0.13 * Math.sin(q) + 0.063 * u * Math.sin(2 * p)
    const airGain = 0.28 + 0.82 * u
    const edge = (1 - Math.exp(-t / 0.015)) * (1 - Math.exp(-(seconds - t) / 0.0055))
    out[i] = edge * (0.08 + 0.92 * u ** 1.45) * (body + airGain * Math.tanh(1.6 * air[i]!))
    p += 2 * Math.PI * f / sr
    q += 2 * Math.PI * f * (1.003 + 0.0025 * u) / sr
  }
  return out
}
