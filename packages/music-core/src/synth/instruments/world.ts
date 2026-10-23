// SPDX-License-Identifier: Apache-2.0
/** Oud, kora and charango (docs/spec/music.md, Instrument families). */
import type { Random } from '../prng'
import {
  biquad,
  fadeIn,
  highpass1,
  pluckedString,
  release,
  type Voice,
  type VoiceInput,
} from './voice'

/** A rounded plectrum displacement, with only harmonics below Nyquist. */
function excitation(
  f: number,
  sr: number,
  brightness: number,
  buzz: number,
  phase: number,
  rng: Random,
): Float64Array {
  const x = new Float64Array(Math.ceil(sr / f))
  // Stop below -100 dB as well as at Nyquist; dark risha plucks need few partials.
  const count = Math.min(
    Math.floor((sr * 0.45) / f),
    Math.ceil((Math.log(0.00001) / Math.log(brightness)) * (buzz > 0 ? 4 : 1)),
  )
  for (let h = 1; h <= count; h++) {
    const amplitude =
      (h === 1 ? 1 : brightness ** (h - 1) / h) +
      (h > 2 && h % 2 === 0 ? (buzz * brightness ** (h / 4)) / Math.sqrt(h) : 0)
    const angle = h * phase + (rng.next() - 0.5) * brightness * 0.1
    const w = (2 * Math.PI * h * f) / sr
    const cw = Math.cos(w)
    const sw = Math.sin(w)
    let c = Math.cos(angle)
    let s = Math.sin(angle)
    for (let i = 0; i < x.length; i++) {
      x[i] = x[i]! + amplitude * s
      const next = c * cw - s * sw
      s = s * cw + c * sw
      c = next
    }
  }
  const peak = x.reduce((a, v) => Math.max(a, Math.abs(v)), 0)
  for (let i = 0; i < x.length; i++) x[i] = (0.55 * x[i]!) / peak
  return x
}

function string(out: Float64Array, v: VoiceInput, f: number, weight: number, delay = 0, buzz = 0) {
  const brightness = v.p.brightness! * (0.7 + 0.3 * v.vel)
  const offset = Math.round(delay * v.sr)
  const x = excitation(f, v.sr, brightness, buzz, (2 * Math.PI * f * offset) / v.sr, v.rng)
  for (let i = 0; i < x.length; i++) x[i] = x[i]! * weight
  pluckedString(out.subarray(offset), f, v.sr, x, v.p.decay!, 0.5 * (1 - brightness))
}

/** A wooden or skin-covered cavity, with a second mode an octave above it. */
function finish(out: Float64Array, { p, sr, hold }: VoiceInput): Float64Array {
  biquad(out, 'peak', p.tone!, 1 + p.body!, sr, 8 * p.body!)
  biquad(out, 'peak', p.tone! * 2, 1 + p.body!, sr, 4 * p.body!)
  highpass1(out, 20, sr)
  fadeIn(out, sr, 0.002)
  release(out, sr, Math.min(hold, p.decay!), p.release!)
  return out
}

export const WORLD = {
  oud: {
    group: 'plucked',
    author: 'GPT 6 Astra high',
    range: [40, 76],
    params: {
      brightness: { default: 0.45, min: 0.1, max: 0.9, step: 0.01, unit: '' },
      decay: { default: 1.8, min: 0.4, max: 5, step: 0.1, unit: 's' },
      release: { default: 0.12, min: 0.02, max: 0.6, step: 0.01, unit: 's' },
      detune: { default: 3, min: 0, max: 16, step: 0.5, unit: 'cents' },
      tone: { default: 125, min: 100, max: 250, step: 1, unit: 'Hz' },
      body: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render(v) {
      // Two dark nylon courses through the deep lute body's air and wood modes.
      const out = new Float64Array(v.n)
      const ratio = 2 ** (v.p.detune! / 2400)
      string(out, v, v.f / ratio, 0.5)
      string(out, v, v.f * ratio, 0.5)
      return finish(out, v)
    },
  },
  kora: {
    group: 'plucked',
    author: 'GPT 6 Astra high',
    range: [41, 77],
    params: {
      brightness: { default: 0.78, min: 0.1, max: 0.98, step: 0.01, unit: '' },
      decay: { default: 3.2, min: 0.5, max: 7, step: 0.1, unit: 's' },
      release: { default: 0.18, min: 0.02, max: 0.8, step: 0.01, unit: 's' },
      buzz: { default: 0.12, min: 0, max: 0.5, step: 0.01, unit: '' },
      tone: { default: 350, min: 180, max: 650, step: 1, unit: 'Hz' },
      body: { default: 0.35, min: 0, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render(v) {
      // A nylon harp string with bridge-buzz harmonics and a calabash/skin resonance.
      const out = new Float64Array(v.n)
      string(out, v, v.f, 1, 0, v.p.buzz!)
      return finish(out, v)
    },
  },
  charango: {
    group: 'plucked',
    author: 'GPT 6 Astra high',
    range: [64, 88],
    params: {
      brightness: { default: 0.94, min: 0.3, max: 0.99, step: 0.01, unit: '' },
      decay: { default: 2.4, min: 0.4, max: 5, step: 0.1, unit: 's' },
      release: { default: 0.1, min: 0.02, max: 0.6, step: 0.01, unit: 's' },
      detune: { default: 5, min: 0, max: 16, step: 0.5, unit: 'cents' },
      stroke: { default: 0.003, min: 0, max: 0.02, step: 0.001, unit: 's' },
      tone: { default: 900, min: 500, max: 1600, step: 10, unit: 'Hz' },
      body: { default: 0.25, min: 0, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render(v) {
      // A bright unison pair and a quieter octave course, swept by the same stroke.
      const out = new Float64Array(v.n)
      const ratio = 2 ** (v.p.detune! / 2400)
      const octave = v.p.brightness! / 5
      string(out, v, v.f / ratio, (1 - octave) / 2)
      string(out, v, v.f * ratio, (1 - octave) / 2, v.p.stroke!)
      string(out, v, v.f * 2, octave, v.p.stroke! * 2)
      return finish(out, v)
    },
  },
} satisfies Record<string, Voice>
