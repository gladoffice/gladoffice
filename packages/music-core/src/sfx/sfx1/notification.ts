// SPDX-License-Identifier: Apache-2.0
/**
 * Two mallets on tuned wood: a short-lived pair of upper bending modes sits above
 * each soft fundamental. The second bar answers a perfect fourth above the first.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'notification',
  category: 'interface',
  label: 'Notification',
  file: 'notification.wav',
  seconds: 0.7,
  loop: false,
  tags: ['alert', 'ping', 'message', 'ding'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const first = 523.25
  for (let bar = 0; bar < 2; bar++) {
    const offset = bar * 0.184
    const pitch = first * (bar ? 4 / 3 : 1)
    const f = 2 * Math.PI * pitch
    const strikeColour = 0.22 + 0.035 * rng.next()
    const note = buffer(seconds - offset, sr)
    for (let i = 0; i < note.length; i++) {
      const t = i / sr
      const mallet = 1 - Math.exp(-t / 0.005)
      const body = Math.sin(f * t) * Math.exp(-t / (bar ? 0.104 : 0.078))
      const bend = Math.sin(3.96 * f * t) * Math.exp(-t / 0.031)
      const tap = Math.sin(9.65 * f * t) * Math.exp(-t / 0.009)
      note[i] = mallet * (body + strikeColour * bend + 0.066 * tap)
    }
    mix(out, note, sr, offset, bar ? 0.92 : 1)
  }
  return out
}
