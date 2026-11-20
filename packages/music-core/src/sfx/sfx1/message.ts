// SPDX-License-Identifier: Apache-2.0
/**
 * A pair of rounded bubble blips. Each sine sweeps down quickly as a short, gently
 * curved pressure pulse deflates; the little reply starts brighter than the first.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'message',
  category: 'interface',
  label: 'Message',
  file: 'message.wav',
  seconds: 0.4,
  loop: false,
  tags: ['chat', 'incoming', 'blip', 'text'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  for (let k = 0; k < 2; k++) {
    const start = k * 0.13
    const blip = buffer(seconds - start, sr)
    const settle = k ? 485 : 385
    const excursion = (k ? 540 : 475) * (0.99 + 0.02 * rng.next())
    const slide = k ? 0.026 : 0.022
    for (let i = 0; i < blip.length; i++) {
      const t = i / sr
      // Integrated exponential fall gives a continuous oscillator phase at every rate.
      const phase = 2 * Math.PI * (settle * t + excursion * slide * (1 - Math.exp(-t / slide)))
      const puff = (1 - Math.exp(-t / 0.006)) ** 2 * Math.exp(-((t / (k ? 0.065 : 0.052)) ** 2))
      blip[i] = puff * (Math.sin(phase) + 0.08 * Math.sin(2 * phase) * Math.exp(-t / 0.018))
    }
    mix(out, blip, sr, start, k ? 0.84 : 1)
  }
  return out
}
