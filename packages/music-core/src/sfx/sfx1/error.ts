// SPDX-License-Identifier: Apache-2.0
/**
 * Soft refusal: two gated low square-like notes step down one semitone. A double low-pass leaves a rounded, voiced buzz.
 */
import type { Random } from '../../synth/prng'
import { buffer, lowpass, mix, square, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'error',
  category: 'interface',
  label: 'Error',
  file: 'error.wav',
  seconds: 0.45,
  loop: false,
  tags: ['fail', 'wrong', 'denied', 'negative'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const pitches = [220, 220 * 2 ** (-1 / 12)]
  const colour = 1190 + 100 * rng.next()
  pitches.forEach((f, index) => {
    const at = index * seconds * 0.49
    const length = seconds * (index === 0 ? 0.41 : 0.49)
    const env = (t: number) => {
      const attack = 1 - Math.exp(-t / 0.006)
      const release = 1 - Math.exp(-Math.pow((length - t) / 0.031, 2))
      return attack * release * Math.exp(-t / 0.36)
    }
    const pulse = square(Math.round(length * sr), sr, () => f, env)
    mix(out, lowpass(lowpass(pulse, sr, colour), sr, 940), sr, at, index === 0 ? 0.83 : 1)
  })
  return out
}
