// SPDX-License-Identifier: Apache-2.0
/**
 * A broad bright curtain of air folds downward into a dark rolling floor. An
 * independent seeded low noise bed and a quieter mid-bass band support the end.
 */
import type { Random } from '../../synth/prng'
import { buffer, noise, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'downlifter',
  category: 'transitions',
  label: 'Downlifter',
  file: 'downlifter.wav',
  seconds: 2,
  loop: false,
  tags: ['down', 'release', 'sweep', 'fall'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const wind = noise(out.length, rng)
  const centre = (t: number) => 112 + 4750 * Math.exp(-3.85 * t / seconds)
  const curtain = svf(wind, sr, 'band', centre, 0.90)
  const foundation = svf(noise(out.length, rng), sr, 'low', 128, 0.83)
  const breath = svf(wind, sr, 'band', 255, 0.82)
  for (let i = 0; i < out.length; i++) {
    const t = i / sr
    const u = t / seconds
    const edge = (1 - Math.exp(-t / 0.014)) * (1 - Math.exp(-(seconds - t) / 0.095))
    // The broad opening thins as low-frequency noise rolls into the foreground.
    const hiss = (1.02 - 0.58 * u) * curtain[i]!
    const floor = u * (1.85 * foundation[i]! + 0.55 * breath[i]!)
    out[i] = edge * Math.tanh(0.82 * (hiss + floor))
  }
  return out
}
