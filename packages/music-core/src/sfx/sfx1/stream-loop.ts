// SPDX-License-Identifier: Apache-2.0
/**
 * A shallow brook flows continuously through two gently moving stone resonances.
 * Little cavities release upward-pitched bubbles of varied size over the water.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, noise, svf, type Signal } from '../dsp'
import { LOOP_FADE, seamless } from '../loop'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'stream-loop',
  category: 'nature',
  label: 'Stream',
  file: 'streamloop.wav',
  seconds: 6,
  loop: true,
  tags: ['water', 'brook', 'creek', 'loop'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds + LOOP_FADE, sr)
  const cycle = (t: number) => 2 * Math.PI * t / seconds
  const stone = (t: number) => 550 + 145 * Math.sin(9 * cycle(t)) + 60 * Math.cos(17 * cycle(t))
  const flow = noise(out.length, rng)
  const hollow = svf(flow, sr, 'band', stone, 2.8)
  const riffle = svf(noise(out.length, rng), sr, 'band', (t) => 1280 + 235 * Math.cos(6 * cycle(t)), 1.75)
  const sheen = svf(flow, sr, 'band', 2900, 0.75)
  for (let i = 0; i < out.length; i++) out[i] = 0.83 * hollow[i]! + 0.48 * riffle[i]! + 0.055 * sheen[i]!
  for (let at = LOOP_FADE + 0.006; at < seconds - LOOP_FADE - 0.095; at += 0.027 + 0.055 * rng.next()) {
    const decay = 0.010 + 0.009 * rng.next()
    const f = 310 + 510 * rng.next()
    const bend = 105 + 320 * rng.next()
    const voice = buffer(4.9 * decay, sr)
    const size = 0.14 + 0.17 * rng.next()
    for (let i = 0; i < voice.length; i++) {
      const t = i / sr
      const p = 2 * Math.PI * ((f + bend) * t - bend * 0.011 * (1 - Math.exp(-t / 0.011)))
      voice[i] = size * (1 - Math.exp(-t / 0.0022)) * Math.exp(-t / decay) * (Math.sin(p) + 0.13 * Math.sin(2 * p))
    }
    mix(out, voice, sr, at)
  }
  return seamless(out, sr, seconds)
}
