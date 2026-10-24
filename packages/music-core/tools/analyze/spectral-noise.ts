// SPDX-License-Identifier: Apache-2.0
/**
 * The noise residual of a spectral model (docs/spec/music.md, Realism): the recording
 * minus its resynthesized partials, as band levels over time measured with the voice's own
 * band weights and frame size (src/synth/spectral/noise.ts), so analysis and synthesis
 * agree on what a level means. The recording's steady background (room, hiss, rumble) is
 * subtracted.
 */
import { HANN_POWER, NOISE_HOP, NOISE_SIZE, bandWeights } from '../../src/synth/spectral/noise'
import { stft } from './dsp'

/**
 * Band levels (dB, see HANN_POWER) every ms from sample `start` on, one array per band
 * centre, and their time resolution (ms).
 */
export function noiseBands(
  residual: Float64Array,
  start: number,
  sr: number,
  bands: number[],
): { db: Float64Array[]; resolution: number } {
  const weights = bandWeights(bands, NOISE_SIZE, sr)
  // frames centred every hop from `start` on
  const from = Math.max(0, start - NOISE_SIZE / 2)
  const shifted = residual.subarray(from)
  const frames = stft(shifted, NOISE_SIZE, NOISE_HOP)
  const offset = (start - from - NOISE_SIZE / 2) / NOISE_HOP
  const count = Math.max(0, Math.floor(((residual.length - start) * 1000) / sr))
  const totals = weights.map((w) => w.reduce((s, v) => s + v, 0))
  const db = weights.map((w, b) => {
    const power = frames.map((p) => {
      let s = 0
      for (let k = 0; k < p.length; k++) s += w[k]! * p[k]!
      return s / Math.max(1, totals[b]!) / HANN_POWER
    })
    // the background (room, hiss, rumble) is what stays: the median level of the second
    // half of the recording (the hammer's noise is long gone by then)
    const late = power.slice(power.length >> 1).sort((x, y) => x - y)
    const background = late[late.length >> 1] ?? 0
    return Float64Array.from({ length: count }, (_, ms) => {
      const x = (ms * sr) / 1000 / NOISE_HOP + offset
      const j = Math.max(0, Math.min(power.length - 1, Math.round(x)))
      return 10 * Math.log10(Math.max(power[j]! - background, 1e-14))
    })
  })
  return { db, resolution: ((NOISE_SIZE / 2) * 1000) / sr }
}
