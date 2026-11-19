// SPDX-License-Identifier: Apache-2.0
/**
 * Slide whistle down (SFX1): the same faintly airy pipe, played in reverse contour.
 * A steady high note gives way to a fast sweep and a little bobble at the bottom.
 */
import type { Random } from '../../synth/prng'
import { mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'slide-whistle-down',
  category: 'cartoon',
  label: 'Slide whistle down',
  file: 'slidewhistledown.wav',
  seconds: 1,
  loop: false,
  tags: ['whistle', 'fall', 'comedy', 'funny'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round(sr * seconds)
  const wobble = 5.8 + 0.25 * rng.next()
  const pitch = (t: number) => {
    const u = t / seconds
    const smooth = (1 - Math.cos(Math.PI * u)) * 0.5
    const rest = 1 - smooth
    return 446 * 2.96 ** (rest ** 1.32) * (1 + (0.003 + 0.012 * smooth) *
      Math.sin(2 * Math.PI * (wobble * t - 0.45 * t * t)))
  }
  const pressure = (t: number) => {
    const u = t / seconds
    return (1 - Math.exp(-t / 0.025)) * (1 - Math.exp(-(seconds - t) / 0.1)) *
      (0.68 + 0.36 * Math.sin(Math.PI * u ** 0.72) - 0.13 * u +
        0.33 * Math.exp(-(((u - 0.37) / 0.075) ** 2)))
  }
  const pipe = tone(n, sr, pitch, pressure, [0.88, 0.033, 0.023])
  const air = svf(noise(n, rng), sr, 'band', (t) => 1160 + 0.90 * pitch(t), 1.2)
  shape(air, sr, (t) => pressure(t) * (0.13 + 0.19 * (t / seconds) ** 3))
  return mix(pipe, air, sr)
}
