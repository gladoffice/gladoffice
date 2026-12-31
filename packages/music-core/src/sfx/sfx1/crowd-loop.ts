// SPDX-License-Identifier: Apache-2.0
/**
 * Crowd murmur (SFX1): seven wordless voices overlap at different phrase and syllable
 * speeds. Each is unvoiced noise passed through a moving low and high vowel resonance.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, noise, svf, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'crowd-loop',
  category: 'ambience',
  label: 'Crowd murmur',
  file: 'crowdloop.wav',
  seconds: 8,
  loop: true,
  tags: ['crowd', 'people', 'chatter', 'loop', 'ambient'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds + LOOP_FADE, sr)
  const turn = (2 * Math.PI) / seconds
  // Draw the gestures before generating sample-rate-dependent noise.
  const gestures = Array.from({ length: 7 }, () => [
    rng.next() * 2 * Math.PI,
    rng.next() * 2 * Math.PI,
  ])
  for (let v = 0; v < 7; v++) {
    const drive = noise(out.length, rng)
    const p = gestures[v]![0]!
    const q = gestures[v]![1]!
    const low = 370 + 45 * v
    const high = 1120 + 115 * v
    const ph = (v % 3) + 2
    const mouth = (t: number) => Math.sin(turn * (v + 4) * t + p)
    const first = svf(drive, sr, 'band', (t) => low * (1 + 0.19 * mouth(t)), 3.6)
    const second = svf(drive, sr, 'band', (t) => high * (1 - 0.12 * mouth(t)), 5.1)
    const weight = 1 / (1 + 0.17 * v)
    for (let i = 0; i < drive.length; i++) {
      const t = i / sr
      const phrase = 0.54 + 0.46 * Math.cos(turn * ph * t + q)
      const syllables =
        0.5 + 0.5 * Math.sin(turn * (19 + 2 * v) * t + 0.57 * Math.sin(turn * 2 * t + q) + p)
      drive[i] =
        weight *
        (0.13 + phrase * (0.18 + 0.82 * syllables)) *
        (first[i]! + (0.25 + 0.22 * syllables) * second[i]!)
    }
    mix(out, drive, sr)
  }
  return seamless(out, sr, seconds)
}
