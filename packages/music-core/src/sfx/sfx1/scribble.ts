// SPDX-License-Identifier: Apache-2.0
/**
 * Scribble (SFX1): graphite strokes reverse across toothy paper. The wrist changes
 * speed and pressure each stroke; two neighbouring noise bands supply grain and scrape.
 */
import type { Random } from '../../synth/prng'
import { buffer, mix, noise, svf, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'scribble',
  category: 'objects',
  label: 'Scribble',
  file: 'scribble.wav',
  seconds: 1.4,
  loop: false,
  tags: ['pencil', 'writing', 'draw', 'sketch'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  // The pencil writes a few longer lines against shorter return strokes.
  const timing = [0.14, 0.092, 0.171, 0.103, 0.126, 0.131, 0.147, 0.09]
  let at = 0
  for (let j = 0; j < timing.length; j++) {
    const duration = timing[j]! * seconds
    const n = Math.round(duration * sr)
    const gain = (j % 2 ? 0.61 : 0.89) + 0.13 * rng.next()
    const centre = (j % 2 ? 2680 : 1600) + 340 * rng.next()
    const pitch = (t: number) => centre * (0.78 + 0.44 * Math.sin(Math.PI * t / duration))
    const grain = svf(noise(n, rng), sr, 'band', pitch, 0.84)
    const core = svf(noise(n, rng), sr, 'band', 780 + 360 * rng.next(), 1.3)
    const rough = svf(noise(n, rng), sr, 'low', 105, 0.85)
    for (let i = 0; i < n; i++) {
      const u = i / n
      const hand = Math.sin(Math.PI * u) ** (j % 2 ? 1.55 : 0.99)
      const chatter = 1 + 0.13 * Math.sin(2 * Math.PI * (19 + 9 * u) * u) + 2.4 * rough[i]!
      grain[i] = (grain[i]! + 0.36 * core[i]!) * hand * gain * chatter
    }
    mix(out, grain, sr, at)
    at += duration
  }
  return out
}
