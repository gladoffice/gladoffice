// SPDX-License-Identifier: Apache-2.0
/**
 * A four-note mallet tune answers itself with a rolled major triad. The inharmonic
 * upper sides of each bell flicker away before the rounded pitched body.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, partials, shape, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'jingle-success',
  category: 'music',
  label: 'Success jingle',
  file: 'jinglesuccess.wav',
  seconds: 1.6,
  loop: false,
  tags: ['win', 'positive', 'jingle', 'reward'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const strike = (at: number, hertz: number, gain: number, long: boolean) => {
    const length = seconds - at
    const tau = long ? 0.24 : 0.10
    const bell = partials(length, sr, hertz, [
      [1, 0.8, tau], [2.003, 0.20, tau * 0.69],
      [2.68 + 0.025 * rng.next(), 0.16, tau * 0.32], [4.18, 0.08, tau * 0.20],
    ])
    shape(bell, sr, hit(0.0025, 9))
    mix(out, bell, sr, at, gain)
  }
  const root = 587.33
  const phrase = [0, 2, 4, 7]
  const times = [0.004, 0.154, 0.365, 0.526]
  phrase.forEach((step, i) => strike(times[i]! * seconds / 1.6, root * 2 ** (step / 12), 0.73, false))
  for (const [index, step] of [0, 4, 7].entries()) {
    strike(seconds * 0.51 + index * 0.009, root * 2 ** (step / 12), 0.52, true)
  }
  return out
}
