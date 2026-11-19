// SPDX-License-Identifier: Apache-2.0
/**
 * A single liquid bloop: growing cavity pitch bends up from a rounded low onset.
 * A weaker second mode dissolves earlier than the sliding fundamental.
 */
import type { Random } from '../../synth/prng'
import { buffer, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'bubble',
  category: 'objects',
  label: 'Bubble',
  file: 'bubble.wav',
  seconds: 0.25,
  loop: false,
  tags: ['water', 'blip', 'bloop', 'underwater'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const base = 276 + 16 * rng.next()
  const lift = 482 + 22 * rng.next()
  const w = 2 * Math.PI
  for (let i = 0; i < out.length; i++) {
    const t = i / sr
    const tau = seconds * 0.243
    const phase = w * (base * t + lift * (t - tau * (1 - Math.exp(-t / tau))))
    const body = (1 - Math.exp(-t / 0.011)) ** 2 * Math.exp(-t / (seconds * 0.18))
    out[i] = body * (Math.sin(phase) + 0.22 * Math.sin(2.02 * phase) * Math.exp(-t / 0.029))
  }
  return out
}
