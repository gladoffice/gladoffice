// SPDX-License-Identifier: Apache-2.0
/**
 * A single low surge gathers under a curling breaker. A heavy, irregular collapse
 * lands once and gives way to a longer, lighter hiss of foam washing out.
 */
import type { Random } from '../../synth/prng'
import { buffer, noise, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'wave-crash',
  category: 'nature',
  label: 'Wave crash',
  file: 'wavecrash.wav',
  seconds: 3.5,
  loop: false,
  tags: ['sea', 'ocean', 'surf', 'splash'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const at = 0.325 * seconds
  const swell = svf(noise(out.length, rng), sr, 'low', 370, 0.81)
  const white = noise(out.length, rng)
  const spray = svf(white, sr, 'band', 1600, 0.85)
  const foam = svf(noise(out.length, rng), sr, 'band', 3650, 0.71)
  for (let i = 0; i < out.length; i++) {
    const t = i / sr
    const before = Math.min(1, t / at)
    const after = Math.max(0, t - at)
    const weight = (0.055 + 0.96 * before ** 1.52) * Math.exp(-after / 0.37)
    const collapse = (1 - Math.exp(-after / 0.023)) * Math.exp(-after / 0.31)
    const foamTail = (1 - Math.exp(-after / 0.12)) * Math.exp(-after / 0.79)
    const rolling = 1 + 0.09 * Math.cos(2 * Math.PI * (4.7 * t + 0.28 * t * t))
    const edge = (1 - Math.exp(-t / 0.035)) * (1 - Math.exp(-(seconds - t) / 0.08))
    out[i] = edge * rolling * (swell[i]! * (1.2 * weight + 1.3 * collapse)
      + spray[i]! * (0.26 * weight + 0.91 * collapse) + foam[i]! * (0.018 * before + 0.72 * foamTail))
  }
  return out
}
