// SPDX-License-Identifier: Apache-2.0
/**
 * An unevenly rising stream of differently sized air pockets, each sounding a brief
 * pressure-swollen sine with its own launch pitch, buoyancy and lifetime.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'bubbles',
  category: 'objects',
  label: 'Bubbles',
  file: 'bubbles.wav',
  seconds: 1.5,
  loop: false,
  tags: ['water', 'aquarium', 'underwater', 'fizz'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  let t0 = 0.008
  while (t0 < seconds - 0.055) {
    const size = rng.next()
    const base = 260 + 680 * size
    const tail = 0.020 + 0.027 * (1 - size)
    const sweep = 0.24 + rng.next() * 0.43
    const n = Math.round(Math.min(seconds - t0, 5.8 * tail) * sr)
    const gain = 0.48 + 0.39 * rng.next()
    const tRise = 0.014 + rng.next() * 0.014
    const pulse = tone(n, sr, (t) => base * (1 + sweep * (1 - Math.exp(-t / tRise))), (t) => (1 - Math.exp(-t / 0.0036)) ** 2 * Math.exp(-t / tail), [1, 0.085])
    mix(out, pulse, sr, t0, gain)
    t0 += 0.048 + 0.089 * rng.next() ** 1.5
  }
  return out
}
