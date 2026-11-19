// SPDX-License-Identifier: Apache-2.0
/** A zipper slider meshes a row of teeth: short granular ticks pack closer as the pull gains speed, then stop. */
import type { Random } from '../../synth/prng'
import { buffer, hit, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'zipper',
  category: 'objects',
  label: 'Zipper',
  file: 'zipper.wav',
  seconds: 0.7,
  loop: false,
  tags: ['zip', 'bag', 'jacket', 'close'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const teeth: { at: number; pitch: number; force: number }[] = []
  let at = 0.006
  // Make the physical tooth pattern independent of the sample rate.
  while (at < seconds * 0.92) {
    const u = at / seconds
    teeth.push({ at, pitch: 1430 + 660 * u + 160 * rng.next(), force: 0.80 + 0.28 * rng.next() })
    at += (0.96 + 0.08 * rng.next()) / (22 + 52 * u ** 1.2)
  }
  const n = Math.round(0.027 * sr)
  for (const tooth of teeth) {
    const u = tooth.at / seconds
    const rasp = shape(svf(noise(n, rng), sr, 'band', 2500 + 1000 * u, 1.2), sr, hit(0.00065, 0.0028))
    const toothTone = tone(n, sr, t => tooth.pitch * (1 + 0.18 * Math.exp(-t / 0.0017)),
      hit(0.0007, 0.0029), [1, 0.15])
    mix(rasp, toothTone, sr, 0, 0.46)
    mix(out, rasp, sr, tooth.at, tooth.force * (0.78 + 0.22 * Math.sin(Math.PI * u)))
  }
  return out
}
