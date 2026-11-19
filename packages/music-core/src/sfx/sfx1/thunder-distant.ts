// SPDX-License-Identifier: Apache-2.0
/**
 * A distant bank of thunder: low filtered turbulence gathers in broad overlapping
 * swells. The skyline rumble dies away without a bright lightning strike.
 */
import type { Random } from '../../synth/prng'
import { buffer, noise, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'thunder-distant',
  category: 'nature',
  label: 'Distant thunder',
  file: 'thunderdistant.wav',
  seconds: 3.5,
  loop: false,
  tags: ['storm', 'rumble', 'far', 'weather'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const phase = rng.next() * 2 * Math.PI
  const air = noise(out.length, rng)
  const base = svf(svf(air, sr, 'low', 148, 0.8), sr, 'low', 170, 0.73)
  const slope = svf(svf(noise(out.length, rng), sr, 'band', 265, 0.82), sr, 'low', 430, 0.72)
  const ridge = svf(air, sr, 'band', 485, 0.9)
  for (let i = 0; i < out.length; i++) {
    const t = i / sr
    const u = t / seconds
    const rise = 1 - Math.exp(-t / 0.28)
    const retreat = Math.exp(-2.0 * u) * (1 - Math.exp(-(seconds - t) / 0.30))
    const billow = 0.76 + 0.15 * Math.cos(2 * Math.PI * 2.6 * u + phase) +
      0.13 * Math.cos(2 * Math.PI * 4.2 * u - 1)
    out[i] = rise * retreat * billow * (1.47 * base[i]! + 0.67 * slope[i]! + 0.095 * ridge[i]!)
  }
  return out
}
