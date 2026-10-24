// SPDX-License-Identifier: Apache-2.0
/** Short pressure excitation through two broad hand cavities, with coloured skin and room noise. */
import type { Random } from '../synth/prng'
import { noise, svf, type Signal } from './dsp'

export interface ClapType {
  id: number
  /** excitation length, ms */
  burst: number
  /** cavity centre (Hz), Q and relative power (dB) */
  modes: [number, number, number][]
  /** minimum-phase residual colour filter fitted offline, not recorded samples */
  colour: number[]
  /** early room reflections: delay ms and amplitude dB */
  reflections: [number, number][]
  lowpass: number
  /** skin centre, direct RMS dB, decay ms, room RMS dB, room decay ms */
  skin: [number, number, number, number, number][]
  /** Measured log-frequency standard deviation. */
  frequencySpread: number
}

function scaleRms(x: Signal, n: number, target: number) {
  let sum = 0
  for (let i = 0; i < n; i++) sum += x[i]! ** 2
  const gain = target / (Math.sqrt(sum / n) || 1)
  for (let i = 0; i < x.length; i++) x[i] = x[i]! * gain
}

export function renderClap(type: ClapType, sr: number, rng: Random): Signal {
  // The fitted FIR is defined at 22.05 kHz. Resample the generated contact, preserving
  // cavity colour at the AudioContext's rate instead of shifting the digital filter.
  if (sr !== 22050) {
    const source = renderClap(type, 22050, rng)
    return Float64Array.from({ length: Math.round(0.24 * sr) }, (_, i) => {
      const position = (i / sr) * 22050
      const k = Math.min(source.length - 1, Math.floor(position))
      const next = Math.min(source.length - 1, k + 1)
      return source[k]! + (source[next]! - source[k]!) * (position - k)
    })
  }
  const n = Math.round(0.24 * sr)
  const out = new Float64Array(n)
  const shift = Math.exp(rng.gaussian() * type.frequencySpread * 0.35)
  const stretch = Math.exp(rng.gaussian() * 0.1)
  const burst = (type.burst * stretch) / 1000
  const source = noise(n, rng)
  const excitation = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / sr
    // One shared sub-millisecond pressure transient preserves cross-band onset coherence.
    const attack = Math.min(1, t / (burst * 0.65))
    excitation[i] = source[i]! * attack * Math.exp(-Math.max(0, t - burst * 0.65) / (burst * 0.35))
    source[i] = source[i]! * attack * Math.exp(-Math.max(0, t - burst * 0.65) / (0.003 * stretch))
  }
  let cavity: Signal = new Float64Array(n)
  for (const [f, q, db] of type.modes) {
    const band = svf(excitation, sr, 'band', f * shift, q)
    const gain = 10 ** (db / 20)
    for (let i = 0; i < n; i++) cavity[i] = cavity[i]! + band[i]! * gain
  }
  cavity = svf(svf(cavity, sr, 'low', type.lowpass), sr, 'high', 160)
  scaleRms(cavity, Math.round(0.015 * sr), 0.3)
  const room = noise(n, rng)
  for (const [f, db, decay, tailDb, tailMs] of type.skin) {
    if (f >= 0.47 * sr) continue
    const direct = svf(source, sr, 'band', f * shift, 2.3)
    // Keep the measured band decay while feeding every band the same contact excitation.
    for (let i = 0; i < n; i++)
      direct[i] = direct[i]! * Math.exp(-i / sr / ((decay * stretch) / 1000))
    scaleRms(direct, Math.round(0.015 * sr), 10 ** (db / 20))
    const tail = svf(room, sr, 'band', f, 2.3)
    for (let i = 0; i < n; i++) {
      const t = i / sr
      tail[i] = tail[i]! * (1 - Math.exp(-t / 0.004)) * Math.exp(-t / (tailMs / 1000))
    }
    let power = 0
    const lo = Math.round(0.035 * sr),
      hi = Math.round(0.09 * sr)
    for (let i = lo; i < hi; i++) power += tail[i]! ** 2
    const gain = 10 ** (tailDb / 20) / (Math.sqrt(power / (hi - lo)) || 1)
    for (let i = 0; i < n; i++) out[i] = out[i]! + 0.7 * direct[i]! + tail[i]! * gain * 0.75
  }
  for (let i = 0; i < n; i++) out[i] = out[i]! + cavity[i]!
  const high = svf(out, sr, 'high', 130)
  const coloured = new Float64Array(n)
  for (let k = 0; k < type.colour.length; k++)
    for (let i = k; i < n; i++) coloured[i] = coloured[i]! + high[i - k]! * type.colour[k]!
  const reflected = svf(coloured.subarray(0, Math.round(0.008 * sr)), sr, 'high', 1000)
  for (const [ms, db] of type.reflections) {
    const delay = Math.round((ms / 1000) * sr)
    const gain = 10 ** (db / 20)
    for (let i = 0; i < reflected.length && delay + i < n; i++)
      coloured[delay + i] = coloured[delay + i]! + reflected[i]! * gain
  }
  return coloured
}
