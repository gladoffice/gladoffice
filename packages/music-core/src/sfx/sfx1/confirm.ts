// SPDX-License-Identifier: Apache-2.0
/**
 * Confirmation: two quick, rising struck tines a major third apart; the high overtones decay before the fundamentals.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'confirm',
  category: 'interface',
  label: 'Confirm',
  file: 'confirm.wav',
  seconds: 0.35,
  loop: false,
  tags: ['ok', 'accept', 'done', 'positive'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const line = [587.33, 739.99]
  const ring = 1.998 + 0.005 * rng.next()
  line.forEach((f, index) => {
    const at = index * seconds * 0.34
    const n = Math.round((seconds - at) * sr)
    const body = tone(n, sr, () => f, hit(0.0023, index === 0 ? 0.032 : 0.058), [1, 0.12])
    const tine = tone(n, sr, () => ring * f, hit(0.0013, 0.021), [1, 0.09])
    mix(out, body, sr, at, index === 0 ? 0.84 : 1)
    mix(out, tine, sr, at, 0.27)
  })
  return out
}
