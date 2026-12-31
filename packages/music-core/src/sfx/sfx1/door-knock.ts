// SPDX-License-Identifier: Apache-2.0
/** Three knuckle strikes excite hollow wooden panel modes; a short series of darkened, separate room reflections follows each one. */
import type { Random } from '../../synth/prng'
import { buffer, hit, lowpass, mix, noise, partials, shape, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'door-knock',
  category: 'home',
  label: 'Door knock',
  file: 'doorknock.wav',
  seconds: 0.9,
  loop: false,
  tags: ['door', 'knock', 'wood', 'visitor'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const times = [0.009, 0.268, 0.553]
  const gains = [0.82, 1, 0.9]
  for (let k = 0; k < times.length; k++) {
    const base = 151 * (0.965 + 0.075 * rng.next())
    const h = partials(0.33, sr, base, [
      [1, 0.49, 0.058],
      [1.66, 0.74, 0.041],
      [2.69, 0.5, 0.029],
      [4.36, 0.21, 0.019],
    ])
    shape(h, sr, (t) => 1 - Math.exp(-t / 0.0022))
    const skin = svf(noise(h.length, rng), sr, 'band', 985 + 125 * rng.next(), 0.82)
    mix(h, shape(skin, sr, hit(0.001, 0.006)), sr, 0, 0.36)
    const at = times[k]! * seconds
    mix(out, h, sr, at, gains[k]!)
    const reflections = lowpass(h, sr, 625)
    mix(out, reflections, sr, at + 0.027, 0.16 * gains[k]!)
    mix(out, reflections, sr, at + 0.061, 0.075 * gains[k]!)
    mix(out, reflections, sr, at + 0.109, 0.036 * gains[k]!)
  }
  return out
}
