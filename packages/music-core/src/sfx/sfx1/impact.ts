// SPDX-License-Identifier: Apache-2.0
/**
 * A cinematic impact: a fast noisy crack breaks over a heavy, low brass-like body.
 * Recirculating low-mid air gives the long, irregular rumbling release.
 */
import type { Random } from '../../synth/prng'
import { hit, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'impact',
  category: 'transitions',
  label: 'Impact',
  file: 'impact.wav',
  seconds: 1.6,
  loop: false,
  tags: ['boom', 'hit', 'cinematic', 'trailer'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round(seconds * sr)
  const fundamental = 52 + 3 * rng.next()
  const body = tone(n, sr, (t) => fundamental + 76 * Math.exp(-t / 0.037), hit(0.003, 0.33), [0.86, 0.34, 0.12, 0.23, 0.07])
  const crack = shape(svf(noise(n, rng), sr, 'band', (t) => 1150 + 2760 * Math.exp(-t / 0.025), 0.86), sr, hit(0.0015, 0.034))
  mix(body, crack, sr, 0, 0.83)
  const air = shape(svf(noise(n, rng), sr, 'band', (t) => 242 + 170 * Math.exp(-t / 0.45), 0.74), sr, hit(0.019, 0.31))
  const d = Math.round(0.0568 * sr)
  const e = Math.round(0.0832 * sr)
  for (let i = 0; i < n; i++) {
    const t = i / sr
    const drift = 0.83 + 0.17 * Math.cos(2 * Math.PI * 4.8 * t + 0.8)
    const late = (i >= d ? 0.27 * air[i - d]! : 0) - (i >= e ? 0.19 * air[i - e]! : 0)
    air[i] = air[i]! + late
    body[i] = Math.tanh(0.89 * body[i]! + drift * air[i]! * 1.12)
  }
  return body
}
