// SPDX-License-Identifier: Apache-2.0
/**
 * A quick two-octave major arpeggio ends in a luminous, beating chord. The individual
 * synth plucks are dry; closely detuned sustained voices create the final shimmer.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'win',
  category: 'music',
  label: 'Win',
  file: 'win.wav',
  seconds: 2.0,
  loop: false,
  tags: ['victory', 'prize', 'celebrate', 'arpeggio'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const root = 293.66
  for (const [j, step] of [0, 4, 7, 12, 16, 19, 24].entries()) {
    const f = root * 2 ** (step / 12)
    const at = seconds * (0.003 + j * 0.045)
    const pluck = tone(Math.round(sr * 0.20), sr, () => f, hit(0.003, 0.050), [1, 0.26, 0.12])
    mix(out, pluck, sr, at, 0.58 + j * 0.025)
  }
  const at = seconds * 0.37
  for (const [voice, step] of [0, 7, 12, 16].entries()) {
    const f = root * 2 ** (step / 12)
    const onset = at + voice * 0.010
    const n = Math.round((seconds - onset) * sr)
    const phase = rng.next() * 2 * Math.PI
    const hold = (t: number) => (1 - Math.exp(-t / 0.017)) * Math.exp(-t / 0.34)
    const bell = tone(n, sr, () => f, hold, [1, 0.24, 0.10])
    const star = tone(n, sr, () => f * 2.0035,
      t => hold(t) * (0.7 + 0.3 * Math.cos(2 * Math.PI * 7.6 * t + phase)))
    mix(out, bell, sr, onset, 0.46)
    mix(out, star, sr, onset, 0.19)
  }
  return out
}
