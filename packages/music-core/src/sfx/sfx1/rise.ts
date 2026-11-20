// SPDX-License-Identifier: Apache-2.0
/**
 * A single brushed synth voice takes a breath and glides up one octave. Its upper
 * partials gradually open while the fundamental stays smooth and identifiable.
 */
import type { Random } from '../../synth/prng'
import { buffer, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'rise',
  category: 'transitions',
  label: 'Rise',
  file: 'rise.wav',
  seconds: 1.5,
  loop: false,
  tags: ['up', 'build', 'pitch', 'tension'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, _rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  let p = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / sr
    const u = t / seconds
    const travel = u * u * (3 - 2 * u)
    const f = 320 * 2 ** travel
    const body = Math.sin(p) + (0.04 + 0.25 * travel) * Math.sin(2 * p)
    const sheen = travel * travel * (0.20 * Math.sin(3 * p) + 0.085 * Math.sin(5 * p))
    const ease = (1 - Math.exp(-t / 0.033)) * (1 - Math.exp(-(seconds - t) / 0.036))
    out[i] = ease * (0.34 + 0.56 * u ** 1.35) * (body + sheen)
    p += 2 * Math.PI * f / sr
  }
  return out
}
