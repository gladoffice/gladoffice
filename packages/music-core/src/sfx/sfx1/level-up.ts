// SPDX-License-Identifier: Apache-2.0
/** A clipped, ascending five-note pulse arpeggio opens into a held upper note; a soft filter rounds the pulse edges. */
import type { Random } from '../../synth/prng'
import { buffer, lowpass, mix, type Signal } from '../dsp'
import { SFX1_AUTHOR, type Sfx1Info } from './types'

export const info: Sfx1Info = {
  id: 'level-up',
  category: 'interface',
  label: 'Level up',
  file: 'levelup.wav',
  seconds: 1.0,
  loop: false,
  tags: ['game', 'achievement', 'reward', 'arpeggio'],
  author: SFX1_AUTHOR,
}

export function recipe(sr: number, _rng: Random, seconds: number): Signal {
  const out = buffer(seconds, sr)
  const notes = [349.23, 440, 523.25, 659.25, 880]
  const starts = [0, 0.105, 0.192, 0.285, 0.4]
  const harmonics: number[] = []
  // Fourier coefficients of a centred 36%-wide pulse, with a tapered top end.
  for (let h = 1; h <= 9; h++) {
    harmonics.push(Math.sin(Math.PI * 0.36 * h) / h * Math.exp(-0.18 * (h - 1)))
  }
  for (let k = 0; k < notes.length; k++) {
    const last = k === notes.length - 1
    const start = starts[k]! * seconds
    const span = last ? seconds - start : (starts[k + 1]! - starts[k]!) * seconds * 0.92
    const voice = buffer(span, sr)
    const w = 2 * Math.PI * notes[k]! / sr
    for (let j = 0; j < voice.length; j++) {
      const t = j / sr
      const u = t / span
      const attack = 1 - Math.exp(-t / 0.003)
      const release = last ? Math.exp(-2.25 * u) * (1 - u ** 4) : 1 - u ** 3
      let pulse = 0
      for (let h = 1; h <= harmonics.length && h * notes[k]! < sr * 0.45; h++) {
        pulse += harmonics[h - 1]! * Math.cos(h * w * j)
      }
      voice[j] = pulse * attack * release
    }
    mix(out, lowpass(voice, sr, last ? 3500 : 2600), sr, start)
  }
  return out
}
