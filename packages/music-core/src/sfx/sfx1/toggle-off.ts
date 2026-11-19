// SPDX-License-Identifier: Apache-2.0
/** Switch disengages: initial detent and sprung landing, with complementary pitches and contact bandwidths. */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'toggle-off',
  category: 'interface',
  label: 'Toggle off',
  file: 'toggleoff.wav',
  seconds: 0.12,
  loop: false,
  tags: ['switch', 'disable', 'off', 'ui'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const n = Math.round(0.052 * sr)
  const drift = 1 + (rng.next() - 0.5) * 0.022
  const latch = tone(n, sr, t => (1340 + 55 * Math.exp(-t / 0.003)) * drift, hit(0.0009, 0.0061), [1, 0.19])
  const latchAir = shape(svf(noise(n, rng), sr, 'band', 2560, 0.8), sr, hit(0.0007, 0.0041))
  mix(out, latch, sr, 0.002, 0.78)
  mix(out, latchAir, sr, 0.002, 0.36)
  const land = tone(n, sr, t => (690 + 80 * Math.exp(-t / 0.0026)) * drift, hit(0.0011, 0.0077), [1, 0.07])
  const landAir = shape(svf(noise(n, rng), sr, 'band', 950, 0.85), sr, hit(0.0008, 0.0044))
  mix(out, land, sr, 0.05, 0.75)
  return mix(out, landAir, sr, 0.05, 0.24)
}
