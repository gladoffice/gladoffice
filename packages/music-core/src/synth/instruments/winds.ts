// SPDX-License-Identifier: Apache-2.0
/** Single reeds and the harmonica (docs/spec/music.md, Instrument families). */
import { biquad, fadeIn, highpass1, release, type Voice, type VoiceInput } from './voice'

/** A small per-note band-limited reed table, with sinusoidal pitch vibrato. */
function addReed(
  out: Float64Array,
  f: number,
  sr: number,
  amplitudes: Float64Array,
  depth: number,
  rate: number,
  gain: number,
) {
  const modulation = (Math.LN2 * depth) / 1200
  const count = Math.min(amplitudes.length, Math.floor((sr * 0.45) / (f * (1 + modulation))))
  const size = 1024
  const table = new Float64Array(size + 1)
  for (let i = 0; i < size; i++) {
    const phase = (2 * Math.PI * i) / size
    const twoCos = 2 * Math.cos(phase)
    let previous = 0
    let current = Math.sin(phase)
    let sum = 0
    for (let k = 0; k < count; k++) {
      sum += amplitudes[k]! * current
      const next = twoCos * current - previous
      previous = current
      current = next
    }
    table[i] = gain * sum
  }
  table[size] = table[0]!
  const step = (size * f) / sr
  const lfoStep = (2 * Math.PI * rate) / sr
  const lfoCos = Math.cos(lfoStep)
  const lfoSin = Math.sin(lfoStep)
  let lfoC = 1
  let lfoS = 0
  let phase = 0
  for (let i = 0; i < out.length; i++) {
    const at = phase | 0
    out[i] = out[i]! + table[at]! + (phase - at) * (table[at + 1]! - table[at]!)
    phase += step * (1 + modulation * lfoS)
    if (phase >= size) phase -= size
    const nextC = lfoC * lfoCos - lfoS * lfoSin
    lfoS = lfoS * lfoCos + lfoC * lfoSin
    lfoC = nextC
  }
}

/** Turbulent breath follows the same soft attack and key release as the reed. */
function finish(out: Float64Array, v: VoiceInput, gain: number, breathFrequency: number) {
  const { p, sr, hold, rng } = v
  if (p.breath! > 0) {
    const noise = new Float64Array(out.length)
    for (let i = 0; i < noise.length; i++) noise[i] = rng.next() * 2 - 1
    biquad(noise, 'bandpass', breathFrequency, Math.SQRT1_2, sr)
    for (let i = 0; i < out.length; i++) out[i] = out[i]! + p.breath! * noise[i]!
  }
  const attack = Math.max(1, p.attack! * sr)
  for (let i = 0; i < out.length; i++) {
    const up = Math.min(1, i / attack)
    out[i] = out[i]! * gain * up * up * (3 - 2 * up)
  }
  highpass1(out, 20, sr)
  fadeIn(out, sr, 0.002)
  release(out, sr, hold, p.release!)
  return out
}

export const WINDS = {
  clarinet: {
    group: 'winds',
    author: 'GPT 6.1 Sol xhigh',
    range: [50, 94],
    params: {
      attack: { default: 0.045, min: 0.005, max: 0.3, step: 0.005, unit: 's' },
      release: { default: 0.12, min: 0.03, max: 0.8, step: 0.01, unit: 's' },
      brightness: { default: 0.48, min: 0, max: 1, step: 0.01, unit: '' },
      tone: { default: 0.65, min: 0, max: 1, step: 0.01, unit: '' },
      breath: { default: 0.025, min: 0, max: 0.2, step: 0.005, unit: '' },
      vibratoDepth: { default: 3, min: 0, max: 20, step: 0.5, unit: 'cents' },
      vibratoRate: { default: 5.2, min: 3, max: 8, step: 0.1, unit: 'Hz' },
    },
    seconds: (p, hold) => hold + p.release!,
    render(v) {
      const { f, midi, vel, p, sr, n } = v
      const out = new Float64Array(n)
      const amplitudes = new Float64Array(Math.min(48, Math.floor((sr * 0.45) / f)))
      // A cylindrical bore favours odd modes; the clarion register admits even modes.
      const register = Math.max(0, Math.min(1, (midi - 64) / 20))
      const even = p.tone! * (0.08 + 0.92 * register)
      const cutoff = 1200 + 7000 * p.brightness! * (0.5 + 0.5 * vel)
      for (let i = 0; i < amplitudes.length; i++) {
        const k = i + 1
        amplitudes[i] =
          ((k % 2 ? 1 : even) * Math.exp((-(k - 1) * f) / cutoff)) /
          k ** (1 + 0.8 * (1 - p.brightness!))
      }
      addReed(out, f, sr, amplitudes, p.vibratoDepth!, p.vibratoRate!, 1)
      return finish(out, v, 0.6, cutoff)
    },
  },
  saxophone: {
    group: 'winds',
    author: 'GPT 6.1 Sol xhigh',
    range: [44, 81],
    params: {
      attack: { default: 0.035, min: 0.005, max: 0.3, step: 0.005, unit: 's' },
      release: { default: 0.14, min: 0.03, max: 0.8, step: 0.01, unit: 's' },
      brightness: { default: 0.65, min: 0, max: 1, step: 0.01, unit: '' },
      body: { default: 0.65, min: 0, max: 1, step: 0.01, unit: '' },
      breath: { default: 0.08, min: 0, max: 0.3, step: 0.005, unit: '' },
      vibratoDepth: { default: 14, min: 0, max: 40, step: 0.5, unit: 'cents' },
      vibratoRate: { default: 5.4, min: 3, max: 8, step: 0.1, unit: 'Hz' },
    },
    seconds: (p, hold) => hold + p.release!,
    render(v) {
      const { f, vel, p, sr, n } = v
      const out = new Float64Array(n)
      const amplitudes = new Float64Array(Math.min(48, Math.floor((sr * 0.45) / f)))
      const cutoff = 600 + p.brightness! * (900 + 4500 * vel)
      // A conical reed spectrum through the lower bore and upper vocal-tract formants.
      for (let i = 0; i < amplitudes.length; i++) {
        const k = i + 1
        amplitudes[i] = Math.exp((-(k - 1) * f) / cutoff) / k ** 1.05
      }
      addReed(out, f, sr, amplitudes, p.vibratoDepth!, p.vibratoRate!, 1)
      biquad(out, 'peak', 650, 0.9, sr, 6 * p.body!)
      biquad(out, 'peak', 2000, 1.2, sr, 7 * p.body!)
      return finish(out, v, 0.38, 2000)
    },
  },
  harmonica: {
    group: 'winds',
    author: 'GPT 6.1 Sol xhigh',
    range: [60, 96],
    params: {
      attack: { default: 0.018, min: 0.003, max: 0.2, step: 0.001, unit: 's' },
      release: { default: 0.1, min: 0.03, max: 0.6, step: 0.01, unit: 's' },
      brightness: { default: 0.7, min: 0, max: 1, step: 0.01, unit: '' },
      tone: { default: 0.6, min: 0, max: 1, step: 0.01, unit: '' },
      body: { default: 0.55, min: 0, max: 1, step: 0.01, unit: '' },
      detune: { default: 5, min: 0, max: 12, step: 0.5, unit: 'cents' },
      breath: { default: 0.025, min: 0, max: 0.2, step: 0.005, unit: '' },
    },
    seconds: (p, hold) => hold + p.release!,
    render(v) {
      const { f, vel, p, sr, n } = v
      const out = new Float64Array(n)
      const amplitudes = new Float64Array(Math.min(48, Math.floor((sr * 0.45) / f)))
      const cutoff = 1600 + 6500 * p.brightness! * (0.5 + 0.5 * vel)
      // A dominant free reed and its quieter detuned partner inside a hand cavity.
      for (let i = 0; i < amplitudes.length; i++) {
        const k = i + 1
        amplitudes[i] = Math.exp((-(k - 1) * f) / cutoff) / k ** (1.3 - 0.4 * p.brightness!)
      }
      addReed(out, f, sr, amplitudes, 0, 0, 0.75)
      addReed(out, f * 2 ** (p.detune! / 1200), sr, amplitudes, 0, 0, 0.25)
      const handCutoff = Math.max(f * 1.2, 700 + 6500 * p.tone! ** 2)
      biquad(out, 'lowpass', handCutoff, Math.SQRT1_2, sr)
      biquad(out, 'peak', handCutoff * 0.7, 1, sr, 5 * p.body!)
      return finish(out, v, 0.5, handCutoff)
    },
  },
} satisfies Record<string, Voice>
