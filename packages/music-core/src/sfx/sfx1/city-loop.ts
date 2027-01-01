// SPDX-License-Identifier: Apache-2.0
/**
 * City traffic (SFX1): a window softens the continuous street rumble and three moving
 * road sounds. A car's tire band opens on approach, while its motor pitch falls as it recedes.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'city-loop',
  category: 'ambience',
  label: 'City traffic',
  file: 'cityloop.wav',
  seconds: 8,
  loop: true,
  tags: ['street', 'traffic', 'urban', 'loop', 'ambient'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds + LOOP_FADE, sr)
  const turn = (2 * Math.PI) / seconds
  const offsets = Array.from({ length: 3 }, () => 5 * rng.next())
  const bed = svf(noise(out.length, rng), sr, 'low', 250, 0.73)
  const roadway = svf(noise(out.length, rng), sr, 'band', 480, 0.82)
  mix(bed, roadway, sr, 0, 0.29)
  shape(bed, sr, (t) => 0.72 + 0.075 * Math.cos(2 * turn * t))
  mix(out, bed, sr)
  for (const [j, centre] of [0.205, 0.498, 0.773].entries()) {
    const total = [0.31, 0.35, 0.3][j]! * seconds
    const at = centre * seconds - total * 0.5
    const n = Math.round(total * sr)
    const base = 85 + 14 * j + offsets[j]!
    const near = (t: number) => Math.sin(Math.PI * Math.min(1, t / total)) ** 2
    const tires = svf(noise(n, rng), sr, 'band', (t) => 400 + (850 + j * 95) * near(t), 1.03)
    shape(tires, sr, (t) => (0.51 + j * 0.052) * near(t) ** 1.45)
    const motor = tone(
      n,
      sr,
      (t) => base * (1.15 - 0.26 / (1 + Math.exp(-11 * (t / total - 0.51)))),
      (t) => (0.079 + 0.013 * j) * near(t),
      [0.78, 0.49, 0.29, 0.16, 0.07],
    )
    mix(tires, motor, sr)
    mix(out, tires, sr, at)
  }
  return seamless(out, sr, seconds)
}
