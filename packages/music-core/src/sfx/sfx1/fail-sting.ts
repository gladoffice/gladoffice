// SPDX-License-Identifier: Apache-2.0
/** Three falling muted-brass syllables and a fourth, longer sigh. A warming brass spectrum follows the bent and increasingly wobbly final slide. */
import type { Random } from '../../synth/prng'
import { buffer, lowpass, mix, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'fail-sting',
  category: 'music',
  label: 'Fail',
  file: 'failsting.wav',
  seconds: 1.8,
  loop: false,
  tags: ['lose', 'sad', 'wrong', 'trombone'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, _rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const pitches = [311.13, 277.18, 233.08, 185]
  const onsets = [0, 0.134, 0.273, 0.421]
  for (let k = 0; k < pitches.length; k++) {
    const last = k === 3
    const span = (last ? 1 - onsets[k]! : onsets[k + 1]! - onsets[k]! - 0.012) * seconds
    const frequency = (t: number) => {
      const u = t / span
      const lip = 1 - 0.028 * Math.exp(-t / 0.016)
      const slide = last ? 1 - 0.29 * u : 1 - 0.037 * u
      const wobble = last ? 1 + 0.027 * (1 - Math.exp(-t / 0.18)) * Math.sin(2 * Math.PI * 5.6 * t) : 1
      return pitches[k]! * lip * slide * wobble
    }
    const mouth = (t: number) => {
      const u = t / span
      const breath = last ? (1 - u ** 2) * Math.exp(-u * 0.85) : (1 - u ** 4) * Math.exp(-u * 0.45)
      return (1 - Math.exp(-t / 0.013)) * breath
    }
    const brass = tone(Math.round(span * sr), sr, frequency, mouth, [1, 0.51, 0.41, 0.19, 0.13, 0.065, 0.04])
    mix(out, lowpass(brass, sr, last ? 1330 : 1780), sr, onsets[k]! * seconds)
  }
  return out
}
