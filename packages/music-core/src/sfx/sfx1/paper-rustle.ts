// SPDX-License-Identifier: Apache-2.0
/**
 * Several broad overlapping sheet swipes move at different speeds. A low body band
 * sits beneath their soft hiss; only three short high edgings poke through.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, noise, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'paper-rustle',
  category: 'objects',
  label: 'Paper rustle',
  file: 'paperrustle.wav',
  seconds: 1.2,
  loop: false,
  tags: ['paper', 'sheets', 'handle', 'office'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const strokes = [[0, 0.305, 1], [0.198, 0.285, 0.74], [0.365, 0.411, 0.91], [0.658, 0.342, 0.79]]
  for (const [offset, width, gain] of strokes) {
    const duration = width! * seconds
    const n = Math.round(duration * sr)
    const tint = 780 + 220 * rng.next()
    const cloth = noise(n, rng)
    const high = svf(cloth, sr, 'band', (t) => tint + 820 * Math.sin(Math.PI * t / duration) ** 2, 0.74)
    const body = svf(cloth, sr, 'band', 530, 0.86)
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1)
      const sweep = Math.sin(Math.PI * u ** 0.83) ** 1.28
      high[i] = gain! * sweep * (0.70 * high[i]! + 0.49 * body[i]!)
    }
    mix(out, high, sr, offset! * seconds)
  }
  for (const at of [0.13, 0.46, 0.79]) {
    const stripe = svf(noise(Math.round(0.029 * sr), rng), sr, 'band', 5100 + 450 * rng.next(), 1.3)
    for (let i = 0; i < stripe.length; i++) {
      const t = i / sr
      stripe[i] = stripe[i]! * (1 - Math.exp(-t / 0.0018)) * Math.exp(-t / 0.0078)
    }
    mix(out, stripe, sr, at * seconds, 0.58)
  }
  return out
}
