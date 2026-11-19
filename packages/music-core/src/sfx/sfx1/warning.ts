// SPDX-License-Identifier: Apache-2.0
/**
 * Two identical rounded caution notes. One gently enveloped mid-register pulse is placed twice on the same clock.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'warning',
  category: 'interface',
  label: 'Warning',
  file: 'warning.wav',
  seconds: 0.75,
  loop: false,
  tags: ['caution', 'beep', 'alarm', 'attention'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const length = seconds * 0.314
  const f = 558 + rng.next() * 3
  const gate = (t: number) => {
    const a = Math.sin(Math.PI * Math.min(1, t / 0.020) / 2) ** 2
    const r = Math.sin(Math.PI * Math.min(1, (length - t) / 0.061) / 2) ** 2
    return a * r
  }
  const beep = tone(Math.round(length * sr), sr, () => f, gate, [1, 0.105, 0.045])
  mix(out, beep, sr, 0.008)
  return mix(out, beep, sr, 0.008 + seconds * 0.52)
}
