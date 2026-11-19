// SPDX-License-Identifier: Apache-2.0
/**
 * Rimshot (SFX1): a three-part punchline. The two tom skins bend down off the stick;
 * the last beat is a struck cymbal, a bright wash running over unevenly spaced modes.
 */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, partials, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'rimshot',
  category: 'music',
  label: 'Rimshot',
  file: 'rimshot.wav',
  seconds: 1.2,
  loop: false,
  tags: ['joke', 'drum', 'punchline', 'ba-dum-tss'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  function tom(at: number, hz: number, damp: number, size: number) {
    const n = Math.round(0.34 * sr)
    const body = tone(n, sr, (t) => hz * (1 + 0.29 * Math.exp(-t / 0.031)),
      hit(0.0028, damp), [0.78, 0.15, 0.04])
    const stick = svf(noise(n, rng), sr, 'band', hz * 8, 0.9)
    mix(body, shape(stick, sr, hit(0.0015, 0.011)), sr, 0, 0.54)
    mix(out, body, sr, at, size)
  }
  tom(0, 188, 0.055, 0.83)
  tom(0.25 * seconds, 135, 0.069, 1)
  const release = seconds * 0.48
  const metal = partials(release, sr, 1040, [
    [1, 0.12, 0.12], [1.67, 0.075, 0.16], [2.26, 0.062, 0.096],
    [3.11, 0.044, 0.11], [5.43, 0.033, 0.065],
  ])
  const wash = svf(svf(noise(metal.length, rng), sr, 'high', 1950), sr, 'low', 7300)
  shape(wash, sr, (t) => (1 - Math.exp(-t / 0.004)) *
    (0.65 * Math.exp(-t / 0.158) + 0.67 * Math.exp(-t / 0.045)))
  mix(metal, wash, sr)
  mix(out, metal, sr, seconds - release, 0.74)
  return out
}
