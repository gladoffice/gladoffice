// SPDX-License-Identifier: Apache-2.0
/**
 * A nearby torn crack excites a long, broken roll. Reflections arrive in overlapping
 * low and middle storm bands; the middle roll carries the clap on small speakers.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, noise, shape, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'thunder',
  category: 'nature',
  label: 'Thunder',
  file: 'thunder.wav',
  seconds: 3.5,
  loop: false,
  tags: ['storm', 'lightning', 'rumble', 'weather'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const air = noise(out.length, rng)
  const crack = shape(svf(air, sr, 'band', t => 1400 + 2600 * Math.exp(-t / 0.035), 0.78),
    sr, hit(0.004, 0.060))
  const dark = svf(air, sr, 'low', 157, 0.86)
  const carry = svf(svf(noise(out.length, rng), sr, 'band', t => 253 + 170 * Math.exp(-t / 0.6), 0.83),
    sr, 'low', 850, 0.71)
  const cloud = svf(svf(air, sr, 'band', 647, 0.78), sr, 'low', 1300, 0.72)
  const echoes = [0.0, 0.19, 0.49, 0.84, 1.30, 1.78, 2.39]
  for (let i = 0; i < out.length; i++) {
    const t = i / sr
    let roll = 0
    for (const [j, delay] of echoes.entries()) {
      const age = t - delay * seconds / 3.5
      if (age < 0) continue
      const pressure = (1 - Math.exp(-age / (0.029 + 0.016 * j))) * Math.exp(-age / (0.31 + 0.036 * j))
      roll += pressure * 0.79 ** j
    }
    const tail = 1 - Math.exp(-(seconds - t) / 0.22)
    const bite = i > 0.092 * sr ? crack[i - Math.round(0.092 * sr)]! * 0.40 : 0
    const rumble = (1.67 * dark[i]! + 1.01 * carry[i]! + 0.25 * cloud[i]!) * roll * tail
    out[i] = Math.tanh(1.08 * rumble + 1.20 * crack[i]! + bite)
  }
  return out
}
