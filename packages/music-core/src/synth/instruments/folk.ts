// SPDX-License-Identifier: Apache-2.0
/** Folk plucked strings (docs/spec/music.md, Instrument families). */
import {
  biquad,
  fadeIn,
  highpass1,
  pluckedString,
  release,
  type Voice,
  type VoiceInput,
} from './voice'

/** Band-limited string displacement: the pluck position sets the harmonic notches. */
function excitation(f: number, sr: number, position: number, brightness: number) {
  const out = new Float64Array(Math.round(sr / f))
  const count = Math.ceil(sr / (2 * f)) - 1
  const fundamental = Math.sin(Math.PI * position)
  for (let h = 1; h <= count; h++) {
    const amplitude = Math.sin(Math.PI * h * position) / (fundamental * h ** (2.5 - brightness))
    const w = (2 * Math.PI * h * f) / sr
    const cw = Math.cos(w)
    const sw = Math.sin(w)
    let c = 1
    let s = 0
    for (let i = 0; i < out.length; i++) {
      out[i] = out[i]! + amplitude * s
      const next = c * cw - s * sw
      s = s * cw + c * sw
      c = next
    }
  }
  let peak = 0
  for (const sample of out) peak = Math.max(peak, Math.abs(sample))
  for (let i = 0; i < out.length; i++) out[i] = out[i]! / peak
  return out
}

/** A single string through the air and soundboard (or membrane) resonances. */
function singleString(v: VoiceInput, bassDecay: boolean) {
  const { f, sr, n, p, hold, vel } = v
  const out = new Float64Array(n)
  const brightness = p.brightness! * (0.5 + 0.5 * vel)
  const t60 = p.decay! * (bassDecay ? Math.min(1, Math.sqrt(p.body! / f)) : 1)
  pluckedString(
    out,
    f,
    sr,
    excitation(f, sr, p.pluckPosition!, brightness),
    t60,
    (1 - brightness) / 2,
  )
  biquad(out, 'peak', p.body!, 1 + p.resonance!, sr, 6 * p.resonance!)
  biquad(out, 'peak', p.body! * 3, 1 + p.resonance!, sr, 3 * p.resonance!)
  const gain = p.level! / 10 ** ((6 * p.resonance!) / 20)
  for (let i = 0; i < n; i++) out[i] = out[i]! * gain
  highpass1(out, 20, sr)
  fadeIn(out, sr, 0.002)
  release(out, sr, Math.min(hold, p.decay!), p.release!)
  return out
}

/** Two steel strings; each pick damps the old stroke before exciting the course again. */
function mandolin(v: VoiceInput) {
  const { f, sr, n, p, hold, vel } = v
  const out = new Float64Array(n)
  const brightness = p.brightness! * (0.5 + 0.5 * vel)
  const tremolo = p.tremolo!
  const step = Math.round(sr / p.tremoloRate!)
  const strokeLength = tremolo > 0 ? Math.min(n, step + Math.round(p.release! * sr)) : n
  const stroke = new Float64Array(strokeLength)
  for (const direction of [-1, 1]) {
    const frequency = f * 2 ** ((direction * p.detune!) / 2400)
    pluckedString(
      stroke,
      frequency,
      sr,
      excitation(frequency, sr, (1 - brightness) / 2, brightness),
      p.decay!,
      (1 - brightness) / 2,
    )
  }
  biquad(stroke, 'peak', p.body!, 2, sr, 3)
  biquad(stroke, 'peak', p.body! * 2, 2, sr, 1.5)
  for (let i = 0; i < stroke.length; i++) stroke[i] = stroke[i]! * 0.26
  fadeIn(stroke, sr, 0.002)
  if (tremolo > 0) release(stroke, sr, step / sr, p.release!)
  for (let start = 0; start < n; start += tremolo > 0 ? step : n) {
    if (start > 0 && start >= hold * sr) break
    const gain = start === 0 ? 1 : tremolo
    for (let i = 0; i < stroke.length && start + i < n; i++) {
      out[start + i] = out[start + i]! + stroke[i]! * gain
    }
  }
  highpass1(out, 20, sr)
  fadeIn(out, sr, 0.002)
  release(out, sr, tremolo > 0 ? hold : Math.min(hold, p.decay!), p.release!)
  return out
}

export const FOLK = {
  harp: {
    group: 'plucked',
    author: 'GPT 6 Astra high',
    range: [24, 103],
    params: {
      brightness: { default: 0.2, min: 0, max: 1, step: 0.01, unit: '' },
      decay: { default: 5, min: 0.5, max: 8, step: 0.1, unit: 's' },
      release: { default: 0.22, min: 0.02, max: 1, step: 0.01, unit: 's' },
      pluckPosition: { default: 0.42, min: 0.05, max: 0.5, step: 0.01, unit: '' },
      body: { default: 180, min: 100, max: 400, step: 1, unit: 'Hz' },
      resonance: { default: 0.4, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.7, min: 0.1, max: 0.9, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render: (v) => singleString(v, true),
  },
  banjo: {
    group: 'plucked',
    author: 'GPT 6 Astra high',
    range: [48, 84],
    params: {
      brightness: { default: 0.85, min: 0, max: 1, step: 0.01, unit: '' },
      decay: { default: 1.1, min: 0.3, max: 4, step: 0.1, unit: 's' },
      release: { default: 0.09, min: 0.01, max: 0.5, step: 0.01, unit: 's' },
      pluckPosition: { default: 0.08, min: 0.02, max: 0.5, step: 0.01, unit: '' },
      body: { default: 400, min: 300, max: 500, step: 1, unit: 'Hz' },
      resonance: { default: 1, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.85, min: 0.1, max: 0.9, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render: (v) => singleString(v, false),
  },
  mandolin: {
    group: 'plucked',
    author: 'GPT 6 Astra high',
    range: [55, 91],
    params: {
      brightness: { default: 0.75, min: 0.05, max: 0.95, step: 0.01, unit: '' },
      decay: { default: 1.5, min: 0.3, max: 4, step: 0.1, unit: 's' },
      release: { default: 0.06, min: 0.01, max: 0.2, step: 0.01, unit: 's' },
      detune: { default: 4, min: 0, max: 16, step: 0.1, unit: 'cents' },
      tremolo: { default: 0, min: 0, max: 1, step: 0.01, unit: '' },
      tremoloRate: { default: 12, min: 4, max: 20, step: 0.1, unit: 'Hz' },
      body: { default: 650, min: 400, max: 1000, step: 1, unit: 'Hz' },
    },
    seconds: (p, hold) => (p.tremolo! > 0 ? hold : Math.min(hold, p.decay!)) + p.release!,
    render: mandolin,
  },
  ukulele: {
    group: 'plucked',
    author: 'GPT 6 Astra high',
    range: [60, 81],
    params: {
      brightness: { default: 0.3, min: 0, max: 1, step: 0.01, unit: '' },
      decay: { default: 1.8, min: 0.3, max: 4, step: 0.1, unit: 's' },
      release: { default: 0.1, min: 0.01, max: 0.5, step: 0.01, unit: 's' },
      pluckPosition: { default: 0.32, min: 0.05, max: 0.5, step: 0.01, unit: '' },
      body: { default: 700, min: 450, max: 1200, step: 1, unit: 'Hz' },
      resonance: { default: 0.4, min: 0, max: 1, step: 0.01, unit: '' },
      level: { default: 0.7, min: 0.1, max: 0.9, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render: (v) => singleString(v, false),
  },
} satisfies Record<string, Voice>
