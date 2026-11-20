// SPDX-License-Identifier: Apache-2.0
/**
 * Long whoosh: a broad wind front travels through two overlapping noise colors.
 * An early, warm near-field wash gives way to a delayed, treble-rich far-side wake in mono.
 */
import type { Random } from '../../synth/prng'
import { mix, noise, shape, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'whoosh-long',
  category: 'transitions',
  label: 'Long whoosh',
  file: 'whooshlong.wav',
  seconds: 1.6,
  loop: false,
  tags: ['swish', 'slow', 'transition', 'air'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round(sr * seconds)
  const warm = svf(noise(n, rng), sr, 'band', (t) => {
    const u = t / seconds
    return 410 + 830 * Math.exp(-((u - 0.40) ** 2) / 0.075)
  }, 0.83)
  shape(warm, sr, (t) => {
    const u = t / seconds
    return Math.sin(Math.PI * u) ** 0.90 * (1 - 0.72 * u)
  })
  const air = svf(noise(n, rng), sr, 'band', (t) => {
    const u = t / seconds
    return 1400 + 2200 * Math.exp(-((u - 0.65) ** 2) / 0.055)
  }, 0.91)
  shape(air, sr, (t) => {
    const u = t / seconds
    return Math.sin(Math.PI * u) ** 1.1 * u ** 1.55
  })
  // A short, low-level offset softens the handover without making the file stereo.
  mix(warm, air, sr, 0.019, 0.86)
  return mix(warm, air, sr, 0.031, 0.12)
}
