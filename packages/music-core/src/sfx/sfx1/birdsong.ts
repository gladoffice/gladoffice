// SPDX-License-Identifier: Apache-2.0
/**
 * Three synthetic songbirds exchange phrases. One whistles a curved rising call,
 * one falls from a higher register, and one answers in a low, quick trill.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'birdsong',
  category: 'animals',
  label: 'Birdsong',
  file: 'birdsong.wav',
  seconds: 3.0,
  loop: false,
  tags: ['birds', 'morning', 'chirp', 'spring'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const phrases: [number, number, number][] = [
    [0.002, 0.07, 0],
    [0.105, 0.071, 1],
    [0.206, 0.092, 2],
    [0.332, 0.078, 0],
    [0.441, 0.061, 1],
    [0.546, 0.101, 2],
    [0.689, 0.066, 1],
    [0.786, 0.056, 0],
    [0.872, 0.085, 2],
  ]
  const turn = 2 * Math.PI
  for (const [start, span, bird] of phrases) {
    const at = start * seconds
    const duration = span * seconds
    const n = Math.round(duration * sr)
    const f0 = [2150, 3840, 1760][bird]! * (0.983 + 0.034 * rng.next())
    const speed = 23 + 3 * rng.next()
    const freq = (t: number) => {
      const u = t / duration
      if (bird === 0) return f0 + 950 * Math.sin(0.73 * Math.PI * u) + 55 * Math.sin(turn * 17 * t)
      if (bird === 1) return f0 - 970 * u + 170 * Math.sin(turn * 1.4 * u)
      return f0 + 180 * Math.sin(turn * speed * t) + 210 * u
    }
    const envelope = (t: number) =>
      Math.sin((Math.PI * t) / duration) ** (bird === 1 ? 2.7 : 2.1) *
      (bird === 2 ? 0.23 + 0.77 * (0.5 - 0.5 * Math.cos(turn * speed * t)) ** 1.5 : 1)
    const whistle = tone(n, sr, freq, envelope, [1, bird === 1 ? 0.05 : 0.11])
    mix(out, whistle, sr, at + rng.next() * 0.004, 0.53 + 0.28 * rng.next())
  }
  return out
}
