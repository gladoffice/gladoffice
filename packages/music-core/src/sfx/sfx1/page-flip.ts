// SPDX-License-Identifier: Apache-2.0
/**
 * One leaf lifts and turns in a compact airy flap. A little after its crest the
 * page lands against the book in a short, low, soft slap, with no sliding tail.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, noise, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'page-flip',
  category: 'objects',
  label: 'Page flip',
  file: 'pageflip.wav',
  seconds: 0.635,
  loop: false,
  tags: ['book', 'page', 'flip', 'read'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const flight = seconds * 0.44
  const air = svf(noise(Math.round(flight * sr), rng), sr, 'band', (t) => 1100 + 2450 * (t / flight), 0.78)
  const flutter = 13.2 + 1.3 * rng.next()
  for (let i = 0; i < air.length; i++) {
    const t = i / sr
    const u = t / flight
    const arc = Math.sin(Math.PI * u ** 0.85) ** 1.34
    air[i] = 0.78 * arc * (0.88 + 0.12 * Math.cos(2 * Math.PI * flutter * t)) * air[i]!
  }
  mix(out, air, sr, 0.002)
  const at = 0.51 * seconds
  const impact = buffer(seconds - at, sr)
  const soft = svf(noise(impact.length, rng), sr, 'band', 665, 0.8)
  for (let i = 0; i < impact.length; i++) {
    const t = i / sr
    const tap = (1 - Math.exp(-t / 0.0028)) * Math.exp(-t / 0.0275)
    const p = 2 * Math.PI * (228 * t + 74 * 0.018 * (1 - Math.exp(-t / 0.018)))
    impact[i] = tap * (1.3 * soft[i]! + 0.38 * Math.sin(p) + 0.14 * Math.sin(1.73 * p))
  }
  return mix(out, impact, sr, at)
}
