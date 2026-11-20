// SPDX-License-Identifier: Apache-2.0
/** Hollow wooden cartoon knock: two cavity modes fall together under a dry, short rim tap. */
import type { Random } from '../../synth/prng'
import { hit, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'bonk',
  category: 'cartoon',
  label: 'Bonk',
  file: 'bonk.wav',
  seconds: 0.4,
  loop: false,
  tags: ['head', 'hit', 'comedy', 'knock'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round(seconds * sr)
  const scale = 0.985 + 0.03 * rng.next()
  const cavity = (t: number) => scale * (218 + 410 * Math.exp(-t / 0.026))
  const shell = tone(n, sr, cavity, hit(0.0018, 0.056), [1, 0.068])
  // The shorter non-harmonic sidewall mode makes the initial hollow knock, rather than a pure bass drop.
  const rim = tone(n, sr, (t) => 1.73 * cavity(t), hit(0.0011, 0.029))
  const tap = shape(svf(noise(n, rng), sr, 'band', 1260, 1.38), sr, hit(0.0008, 0.0062))
  mix(shell, rim, sr, 0.0007, 0.39)
  return mix(shell, tap, sr, 0, 0.30)
}
