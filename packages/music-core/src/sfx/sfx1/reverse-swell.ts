// SPDX-License-Identifier: Apache-2.0
/** Reverse cymbal: an original noisy metal wash decays through uneven plate bands, then runs backward into a short cutoff. */
import type { Random } from '../../synth/prng'
import { mix, noise, shape, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'reverse-swell',
  category: 'transitions',
  label: 'Reverse swell',
  file: 'reverseswell.wav',
  seconds: 1.5,
  loop: false,
  tags: ['reverse', 'cymbal', 'build', 'suck'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round(sr * seconds)
  const metal = noise(n, rng)
  const hiss = svf(svf(metal, sr, 'high', 3400), sr, 'low', 7550)
  // Excite different-sized regions of a virtual plate with the same turbulent strike.
  shape(hiss, sr, (t) => 0.70 * Math.exp(-6.5 * t / seconds))
  const bends = [1070, 1685, 2580, 3910, 5080]
  for (let k = 0; k < bends.length; k++) {
    const f = bends[k]! * (0.985 + 0.03 * rng.next())
    const plate = svf(metal, sr, 'band', f, 4.8 + 0.9 * k)
    const rate = 3.9 + k * 0.46
    shape(plate, sr, (t) => Math.exp(-rate * t / seconds))
    mix(hiss, plate, sr, 0, 0.45)
  }
  // Only the freshly synthesised vibration is reversed; the final anti-click fade is the kit's.
  return hiss.reverse()
}
