// SPDX-License-Identifier: Apache-2.0
/**
 * An uneven digital stutter. Three repeated burst pitches jump between registers;
 * each has a slewed buzzy carrier and an independently seeded, band-limited dirt gate.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'glitch',
  category: 'transitions',
  label: 'Glitch',
  file: 'glitch.wav',
  seconds: 0.6,
  loop: false,
  tags: ['digital', 'stutter', 'error', 'tech'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const events: [number, number, number][] = [
    [0.01, 0.10, 330], [0.145, 0.10, 330], [0.28, 0.065, 880],
    [0.375, 0.065, 880], [0.475, 0.15, 237], [0.67, 0.07, 659],
    [0.765, 0.07, 659], [0.865, 0.125, 352],
  ]
  for (const [on, width, base] of events) {
    const length = width * seconds
    const n = Math.round(length * sr)
    const gate = (t: number) => (1 - Math.exp(-t / 0.0018)) * (1 - Math.exp(-(length - t) / 0.003)) * (0.84 + 0.16 * Math.cos(2 * Math.PI * 47 * t))
    const buzz = tone(n, sr, (t) => base * (1 + 0.045 * Math.exp(-t / 0.0026)), gate, [1, 0.28, 0.19, 0.11, 0.07])
    const grit = shape(svf(noise(n, rng), sr, 'band', 2700 + base, 0.92), sr, gate)
    mix(out, buzz, sr, on * seconds, 0.76)
    mix(out, grit, sr, on * seconds, 0.35)
  }
  return out
}
