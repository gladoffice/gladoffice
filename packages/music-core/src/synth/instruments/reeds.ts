// SPDX-License-Identifier: Apache-2.0
/** Accordion, bandoneon and bagpipe (docs/spec/music.md, Instrument families). */
import { biquad, fadeIn, highpass1, mtof, release, type Voice, type VoiceInput } from './voice'

/** A pulse-like reed spectrum below Nyquist, stored in a small per-render Fourier table. */
function addReed(
  out: Float64Array,
  f: number,
  sr: number,
  brightness: number,
  tone: number,
  level: number,
) {
  const cutoff = tone * (1 + brightness)
  const count = Math.min(Math.ceil(sr / (2 * f)) - 1, Math.ceil((4 * cutoff) / f))
  const amps = new Float64Array(count)
  for (let k = 1; k <= count; k++) {
    const even = k % 2 ? 1 : 0.35 + 0.65 * brightness
    const rolloff = Math.exp(-0.5 * ((k * f) / cutoff) ** 2)
    amps[k - 1] = (even * rolloff) / k ** (1.4 - 0.4 * brightness)
  }
  const size = 1024
  const table = new Float64Array(size + 1)
  const angle = (2 * Math.PI) / size
  const cw = Math.cos(angle)
  const sw = Math.sin(angle)
  let c = 1
  let s = 0
  for (let i = 0; i < size; i++) {
    let previous = 0
    let current = s
    let sum = 0
    for (let k = 0; k < count; k++) {
      sum += amps[k]! * current
      const next = 2 * c * current - previous
      previous = current
      current = next
    }
    table[i] = sum
    const nextC = c * cw - s * sw
    s = s * cw + c * sw
    c = nextC
  }
  table[size] = table[0]!
  const step = (f * size) / sr
  let phase = 0
  for (let i = 0; i < out.length; i++) {
    const index = Math.floor(phase)
    const fraction = phase - index
    const sample = table[index]! + fraction * (table[index + 1]! - table[index]!)
    out[i] = out[i]! + level * sample
    phase += step
    if (phase >= size) phase -= size
  }
}

/** Three free-reed ranks, a chamber resonance and slowly breathing bellows pressure. */
function freeReeds({ f, hold, vel, p, sr, n }: VoiceInput): Float64Array {
  const out = new Float64Array(n)
  const brightness = p.brightness! * (0.6 + 0.4 * vel)
  const ratio = 2 ** (p.detune! / 1200)
  addReed(out, f, sr, brightness, p.tone!, p.level! / 2)
  addReed(out, f / ratio, sr, brightness, p.tone!, p.level! / 4)
  addReed(out, f * ratio, sr, brightness, p.tone!, p.level! / 4)
  biquad(out, 'peak', p.tone!, 1, sr, 4 * brightness)
  biquad(out, 'lowpass', p.tone! * (1 + 2 * brightness), Math.SQRT1_2, sr)

  const swellRate = Math.exp(-1 / (p.swell! * sr))
  const breathAngle = (2 * Math.PI) / (6 * p.swell! * sr)
  const breathC = Math.cos(breathAngle)
  const breathS = Math.sin(breathAngle)
  let rise = 1
  let c = 1
  let s = 0
  for (let i = 0; i < n; i++) {
    out[i] = out[i]! * (1 - 0.5 * rise) * (1 + 0.035 * s)
    rise *= swellRate
    const nextC = c * breathC - s * breathS
    s = s * breathC + c * breathS
    c = nextC
  }
  highpass1(out, 20, sr)
  fadeIn(out, sr, p.attack!)
  release(out, sr, hold, p.release!)
  return out
}

export const REEDS = {
  accordion: {
    group: 'keys',
    author: 'GPT 6 Astra xhigh',
    range: [41, 93],
    params: {
      attack: { default: 0.015, min: 0.003, max: 0.2, step: 0.001, unit: 's' },
      release: { default: 0.15, min: 0.03, max: 0.8, step: 0.01, unit: 's' },
      detune: { default: 8, min: 0, max: 18, step: 0.1, unit: 'cents' },
      brightness: { default: 0.7, min: 0, max: 1, step: 0.01, unit: '' },
      tone: { default: 1900, min: 800, max: 4000, step: 10, unit: 'Hz' },
      swell: { default: 0.3, min: 0.05, max: 2, step: 0.01, unit: 's' },
      level: { default: 0.48, min: 0.1, max: 0.65, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => hold + p.release!,
    render: freeReeds,
  },
  bandoneon: {
    group: 'keys',
    author: 'GPT 6 Astra xhigh',
    range: [36, 91],
    params: {
      attack: { default: 0.02, min: 0.003, max: 0.2, step: 0.001, unit: 's' },
      release: { default: 0.12, min: 0.03, max: 0.8, step: 0.01, unit: 's' },
      detune: { default: 0.7, min: 0, max: 5, step: 0.1, unit: 'cents' },
      brightness: { default: 0.35, min: 0, max: 1, step: 0.01, unit: '' },
      tone: { default: 1100, min: 600, max: 3000, step: 10, unit: 'Hz' },
      swell: { default: 0.4, min: 0.05, max: 2, step: 0.01, unit: 's' },
      level: { default: 0.5, min: 0.1, max: 0.65, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => hold + p.release!,
    render: freeReeds,
  },
  bagpipe: {
    group: 'winds',
    author: 'GPT 6 Astra xhigh',
    range: [67, 81],
    params: {
      brightness: { default: 0.85, min: 0, max: 1, step: 0.01, unit: '' },
      tone: { default: 2400, min: 1200, max: 4000, step: 10, unit: 'Hz' },
      resonance: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      drone: { default: 0.35, min: 0, max: 1, step: 0.01, unit: '' },
      pitch: { default: 57, min: 48, max: 69, step: 1, unit: '' },
      release: { default: 0.12, min: 0.03, max: 0.8, step: 0.01, unit: 's' },
      level: { default: 0.29, min: 0.1, max: 0.5, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => hold + p.release!,
    render({ f, hold, vel, p, sr, n }) {
      // A nasal double-reed chanter over bass and tenor single-reed drones.
      const out = new Float64Array(n)
      const brightness = p.brightness! * (0.6 + 0.4 * vel)
      addReed(out, f, sr, brightness, p.tone!, p.level!)
      biquad(out, 'peak', p.tone!, 1.5, sr, 12 * p.resonance!)
      biquad(out, 'lowpass', p.tone! * (1 + 2 * brightness), Math.SQRT1_2, sr)
      const tonic = mtof(p.pitch!)
      addReed(out, tonic / 4, sr, brightness, p.tone! / 4, p.level! * p.drone!)
      addReed(out, tonic / 2, sr, brightness, p.tone! / 4, (p.level! * p.drone!) / 2)
      highpass1(out, 20, sr)
      // The bag supplies continuous pressure; only suppress the initial sample discontinuity.
      fadeIn(out, sr, 0.002)
      release(out, sr, hold, p.release!)
      return out
    },
  },
} satisfies Record<string, Voice>
