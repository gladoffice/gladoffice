// SPDX-License-Identifier: Apache-2.0
/**
 * Continuous fine rain behind small, soft impacts on wet ground. The patters vary
 * in spacing, pitch and size, but there is no gust, thunder, or quiet seam.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, noise, svf, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'rain-loop',
  category: 'nature',
  label: 'Rain',
  file: 'rainloop.wav',
  seconds: 8,
  loop: true,
  tags: ['rain', 'weather', 'storm', 'loop'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds + LOOP_FADE, sr)
  const white = noise(out.length, rng)
  const distant = svf(white, sr, 'band', 2080, 0.72)
  const fine = svf(white, sr, 'band', 4650, 0.87)
  for (let i = 0; i < out.length; i++) {
    const phase = 2 * Math.PI * i / (sr * seconds)
    out[i] = (1 + 0.035 * Math.cos(3 * phase)) * (0.48 * distant[i]! + 0.19 * fine[i]!)
  }
  for (let at = LOOP_FADE + 0.008; at < seconds - LOOP_FADE - 0.065; at += 0.008 + 0.037 * rng.next()) {
    const decay = 0.004 + 0.005 * rng.next()
    const cover = Math.round(6.4 * decay * sr)
    const f = 720 + 1650 * rng.next()
    const tick = svf(noise(cover, rng), sr, 'band', 2700 + 900 * rng.next(), 0.8)
    const weight = 0.10 + 0.18 * rng.next()
    for (let i = 0; i < cover; i++) {
      const t = i / sr
      const wet = Math.sin(2 * Math.PI * (f * t + 110 * 0.0025 * (1 - Math.exp(-t / 0.0025))))
      tick[i] = weight * (1 - Math.exp(-t / 0.0011)) * Math.exp(-t / decay) * (0.65 * wet + tick[i]!)
    }
    mix(out, tick, sr, at)
  }
  return seamless(out, sr, seconds)
}
