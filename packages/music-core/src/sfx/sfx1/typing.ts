// SPDX-License-Identifier: Apache-2.0
/**
 * Uneven runs of laptop keys. A fingertip compresses a short-lived plastic shell mode
 * through a bed of filtered friction. A wider, lower space bar punctuates the phrase.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'typing',
  category: 'interface',
  label: 'Typing',
  file: 'typing.wav',
  seconds: 2.5,
  loop: false,
  tags: ['keyboard', 'keys', 'computer', 'office'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const keys: { at: number; pitch: number; gain: number; space: boolean }[] = []
  // Schedule independently of the number of random noise samples at any playback rate.
  let at = 0.007
  for (let i = 0; at < seconds - 0.1; i++) {
    const space = i % 7 === 3
    keys.push({ at, pitch: (space ? 355 : 650) + 175 * rng.next(), gain: (space ? 1.25 : 0.8) + 0.2 * rng.next(), space })
    at += 0.081 + 0.083 * rng.next() + (space ? 0.076 : 0)
  }
  for (const key of keys) {
    const n = Math.round(sr * 0.095)
    const dome = tone(n, sr, t => key.pitch * (1 + 0.11 * Math.exp(-t / 0.006)),
      hit(0.0018, key.space ? 0.013 : 0.009), [1, 0.15])
    const grain = shape(svf(noise(n, rng), sr, 'band', key.space ? 1400 : 2280, 0.67),
      sr, hit(0.001, 0.009))
    mix(dome, grain, sr, 0.001, 0.75)
    mix(out, dome, sr, key.at, key.gain)
  }
  return out
}
