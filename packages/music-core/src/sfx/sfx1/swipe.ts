// SPDX-License-Identifier: Apache-2.0
/** A light touch-screen flick: a brief, dry friction band brightens as the finger lifts, then evaporates. */
import type { Random } from '../../synth/prng'
import { noise, shape, svf, swell, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'swipe',
  category: 'interface',
  label: 'Swipe',
  file: 'swipe.wav',
  seconds: 0.25,
  loop: false,
  tags: ['touch', 'flick', 'screen', 'gesture'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const n = Math.round(seconds * sr)
  const dry = svf(noise(n, rng), sr, 'high', 1250)
  const brush = svf(dry, sr, 'band', (t) => 1750 + 3500 * (1 - Math.exp(-4 * t / seconds)), 1.05)
  const contact = swell(seconds, 0.62)
  return shape(brush, sr, (t) => contact(t) * (0.85 + 0.15 * Math.cos(29 * t)))
}
