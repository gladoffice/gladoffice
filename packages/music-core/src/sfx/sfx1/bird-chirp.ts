// SPDX-License-Identifier: Apache-2.0
/**
 * A little bird makes a two-syllable tweet: a fine upward scoop followed by a longer
 * downward hook. Smooth whistle envelopes keep the break between syllables distinct.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'bird-chirp',
  category: 'animals',
  label: 'Bird chirp',
  file: 'birdchirp.wav',
  seconds: 0.6,
  loop: false,
  tags: ['bird', 'tweet', 'chirp', 'cute'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const k = 0.99 + rng.next() * 0.02
  for (let syllable = 0; syllable < 2; syllable++) {
    const at = seconds * (syllable ? 0.419 : 0.013)
    const span = seconds * (syllable ? 0.43 : 0.288)
    const n = Math.round(span * sr)
    const f = (t: number) => {
      const u = t / span
      return (
        k *
        (syllable
          ? 3350 - 1140 * u + 92 * Math.sin(2 * Math.PI * 3 * u)
          : 1840 + 1360 * u + 155 * Math.sin(Math.PI * u))
      )
    }
    const envelope = (t: number) => Math.sin((Math.PI * t) / span) ** (syllable ? 1.65 : 1.8)
    mix(out, tone(n, sr, f, envelope, [1, 0.075]), sr, at, syllable ? 1 : 0.86)
  }
  return out
}
