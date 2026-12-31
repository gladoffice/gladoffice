// SPDX-License-Identifier: Apache-2.0
/**
 * A continuous nocturnal chorus of three insect resonators. Each has its own
 * rasp pulse rate and longer call grouping, both fitted to whole cycles per loop.
 */
import type { Random } from '../../synth/prng'
import { buffer, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'crickets-loop',
  category: 'animals',
  label: 'Crickets',
  file: 'cricketsloop.wav',
  seconds: 6.0,
  loop: true,
  tags: ['night', 'insects', 'summer', 'loop'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const long = seconds + LOOP_FADE
  const out = buffer(long, sr)
  const tau = 2 * Math.PI
  const voices: [number, number, number, number][] = [
    [3537, 139, 12, 0.85],
    [4183, 166, 15, 0.72],
    [4621, 193, 19, 0.49],
  ]
  for (let j = 0; j < voices.length; j++) {
    const [pitch, pulseCycles, callCycles, gain] = voices[j]!
    const f = Math.round(pitch * seconds) / seconds
    const p = rng.next()
    const turn = (0.13 + j * 0.33 + rng.next() * 0.044) % 1
    const carrierPhase = rng.next() * tau
    for (let i = 0; i < out.length; i++) {
      const t = i / sr
      const u = t / seconds
      const group = 0.1 + 0.9 * (0.5 + 0.5 * Math.cos(tau * (callCycles * u + turn))) ** 1.7
      const rasp = 0.045 + 0.955 * (0.5 + 0.5 * Math.cos(tau * (pulseCycles * u + p))) ** 2
      const phi = tau * f * t + carrierPhase + 0.19 * Math.sin(tau * (pulseCycles * u + p))
      out[i] = out[i]! + gain * group * rasp * (Math.sin(phi) + 0.072 * Math.sin(2 * phi))
    }
  }
  return seamless(out, sr, seconds)
}
