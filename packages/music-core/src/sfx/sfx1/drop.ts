// SPDX-License-Identifier: Apache-2.0
/**
 * A descending pitch dives through the mids and meets a separate sub impact. A
 * short 270 Hz shell resonance and the sub's overtones give the landing some weight.
 */
import type { Random } from '../../synth/prng'
import { buffer, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'drop',
  category: 'transitions',
  label: 'Drop',
  file: 'drop.wav',
  seconds: 1.2,
  loop: false,
  tags: ['down', 'fall', 'bass', 'cinematic'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, _rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const at = 0.32 * seconds
  const tau = 2 * Math.PI
  for (let i = 0; i < out.length; i++) {
    const t = i / sr
    const phase = tau * (57 * t + 595 * 0.105 * (1 - Math.exp(-t / 0.105)))
    const plunge = (1 - Math.exp(-t / 0.004)) * Math.exp(-t / 0.22)
    let y = 0.73 * plunge * (Math.sin(phase) + 0.16 * Math.sin(2 * phase))
    if (t >= at) {
      const v = t - at
      const p = tau * (51 * v + 33 * 0.042 * (1 - Math.exp(-v / 0.042)))
      const hit = (1 - Math.exp(-v / 0.009)) * Math.exp(-v / 0.20)
      const shell = Math.sin(tau * (266 * v + 16 * 0.06 * (1 - Math.exp(-v / 0.06)))) * Math.exp(-v / 0.13)
      y += hit * (1.18 * Math.sin(p) + 0.34 * Math.sin(2 * p) + 0.23 * Math.sin(4 * p) + 0.3 * shell)
    }
    out[i] = Math.tanh(1.12 * y)
  }
  return out
}
