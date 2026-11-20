// SPDX-License-Identifier: Apache-2.0
/**
 * Slide whistle up (SFX1): a breath catches the pipe, then the lifted slide pushes its
 * nearly sinusoidal tone up a twelfth. The hand vibrato is strongest on the held top.
 */
import type { Random } from '../../synth/prng'
import { mix, noise, shape, svf, tone, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'slide-whistle-up',
  category: 'cartoon',
  label: 'Slide whistle up',
  file: 'slidewhistleup.wav',
  seconds: 1,
  loop: false,
  tags: ['whistle', 'rise', 'comedy', 'funny'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round(seconds * sr)
  const phase = rng.next() * 2 * Math.PI
  const pitch = (t: number) => {
    const u = Math.min(1, (t / seconds) / 0.9)
    const slide = u * u * (3 - 2 * u)
    return 442 * 3.04 ** slide * (1 + (0.003 + 0.009 * slide) *
      Math.sin(2 * Math.PI * (5.5 * t + 0.65 * t * t) + phase))
  }
  const flow = (t: number) => {
    const u = t / seconds
    return (1 - Math.exp(-t / 0.039)) * (1 - Math.exp(-(seconds - t) / 0.068)) *
      (0.55 + 0.4 * Math.sin(Math.PI * u) + 0.18 * u +
        0.30 * Math.exp(-(((u - 0.68) / 0.066) ** 2)))
  }
  const pipe = tone(n, sr, pitch, flow, [0.88, 0.033, 0.023])
  const air = svf(noise(n, rng), sr, 'band', (t) => 1170 + 0.88 * pitch(t), 1.2)
  shape(air, sr, (t) => flow(t) * (0.13 + 0.42 * Math.exp(-t / 0.068)))
  return mix(pipe, air, sr)
}
