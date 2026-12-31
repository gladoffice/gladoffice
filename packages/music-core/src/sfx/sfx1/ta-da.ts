// SPDX-License-Identifier: Apache-2.0
/**
 * A short upbeat leads to a three-voice brass reveal. Each voice blooms into bright
 * harmonics, holds its pitch, then decays with a different slow lip vibrato.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'ta-da',
  category: 'music',
  label: 'Ta-da',
  file: 'tada.wav',
  seconds: 1.8,
  loop: false,
  tags: ['reveal', 'fanfare', 'surprise', 'announce', 'tada'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const horn = (f: number, duration: number, long: boolean) => {
    const phase = rng.next() * 2 * Math.PI
    const signal = tone(
      Math.round(sr * duration),
      sr,
      (t) =>
        f * (1 - 0.014 * Math.exp(-t / 0.016) + (long ? 0.0018 : 0) * Math.sin(32 * t + phase)),
      (t) =>
        (1 - Math.exp(-t / (long ? 0.024 : 0.011))) *
        (long ? 0.63 * Math.exp(-t / 0.44) + 0.37 * Math.exp(-t / 0.14) : Math.exp(-t / 0.061)),
      [1, 0.58, 0.36, 0.23, 0.16, 0.1, 0.06],
    )
    return svf(
      signal,
      sr,
      'low',
      (t) => 1500 + 3100 * (1 - Math.exp(-t / 0.026)) * Math.exp(-t / 0.44),
      0.67,
    )
  }
  const pickup = seconds * 0.113
  mix(out, horn(349.23, pickup, false), sr, 0.003, 0.88)
  const at = seconds * 0.157
  for (const [j, step] of [0, 4, 7].entries()) {
    const start = at + j * 0.008
    mix(out, horn(466.16 * 2 ** (step / 12), seconds - start, true), sr, start, 0.49)
  }
  return out
}
