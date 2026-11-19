// SPDX-License-Identifier: Apache-2.0
/**
 * Three spaced, rounded midrange calls. Sine body and a soft band-limited triangle
 * shoulder stay smooth at each onset and release; only the middle pitch nudges up.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'alert',
  category: 'interface',
  label: 'Alert',
  file: 'alert.wav',
  seconds: 0.9,
  loop: false,
  tags: ['attention', 'warning', 'reminder', 'beep'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, _rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  for (let call = 0; call < 3; call++) {
    const at = 0.009 + call * 0.269
    const duration = call === 2 ? 0.231 : 0.161
    const note = buffer(duration, sr)
    const freq = call === 1 ? 622.25 : 554.37
    for (let i = 0; i < note.length; i++) {
      const t = i / sr
      const ramp = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, t / 0.013))
      const fade = 0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, (duration - t) / 0.051))
      const p = 2 * Math.PI * freq * t
      // 1, -1/9, +1/25, -1/49 are the first odd partials of a triangle.
      const triangle = Math.sin(p) - Math.sin(3 * p) / 9 + Math.sin(5 * p) / 25 - Math.sin(7 * p) / 49
      note[i] = ramp * fade * (0.48 * Math.sin(p) + 0.52 * triangle)
    }
    mix(out, note, sr, at, call === 1 ? 1 : 0.9)
  }
  return out
}
