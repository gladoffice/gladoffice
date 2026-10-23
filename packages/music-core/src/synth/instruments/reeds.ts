// SPDX-License-Identifier: Apache-2.0
/** Accordion, bandoneon and bagpipe (docs/spec/music.md, Instrument families). */
import { dataOf } from '../data'
import { modelOf } from '../spectral/models'
import { fft } from '../spectral/noise'
import { blend, dynamicPosition } from '../spectral/voice'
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
  addHarmonics(out, f, sr, amps, level)
}

/** A band-limited Fourier table generated from amplitudes, never from recorded samples. */
function addHarmonics(out: Float64Array, f: number, sr: number, amps: Float64Array, level: number) {
  const count = Math.min(amps.length, Math.floor((sr * 0.47) / f))
  const size = 1024
  const table = fourierTable(amps.subarray(0, count))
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

/** Construct a periodic table from Fourier coefficients, not recorded samples. */
function fourierTable(amps: Float64Array): Float64Array {
  const size = 1024
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  for (let k = 1; k <= Math.min(amps.length, size / 2 - 1); k++) {
    im[k] = -amps[k - 1]! / 2
    im[size - k] = amps[k - 1]! / 2
  }
  fft(re, im, true)
  const table = new Float64Array(size + 1)
  table.set(re)
  table[size] = table[0]!
  return table
}

/** One generated note per model; a new pitch replaces the previous entry. */
const reedTables = new WeakMap<
  ReturnType<typeof modelOf>,
  {
    midi: number
    position: number
    limit: number
    last: number
    tables: Float64Array[]
  }
>()

/**
 * Spectral-model interpolation with generated tables between envelope knots. Reeds are
 * harmonic and do not need the engine's per-partial inharmonic oscillators. Crossfading
 * these Fourier tables preserves the measured changing spectrum with less oscillator work.
 */
function measuredReed(name: string, v: VoiceInput, detune = 0): Float64Array {
  const { f, midi, vel, sr, n, p } = v
  const model = modelOf(name)
  const position = dynamicPosition(model, vel, p.brightness)
  const limit = Math.floor((sr * 0.46) / f)
  let cached = reedTables.get(model)
  if (!cached || cached.midi !== midi || cached.position !== position || cached.limit !== limit) {
    const note = blend(model, midi, position)
    const last = note.sustain
    const count = Math.min(limit, Math.max(...note.partials.map((q) => q.k)))
    const tables = model.grid.slice(0, last + 1).map((_, j) => {
      const amps = new Float64Array(count)
      for (const partial of note.partials)
        if (partial.k <= count && partial.env[j]! > note.floor)
          amps[partial.k - 1] = 10 ** (partial.env[j]! / 20)
      return fourierTable(amps)
    })
    cached = { midi, position, limit, last, tables }
    reedTables.set(model, cached)
  }
  const { last, tables } = cached
  const size = 1024
  const step = (f * size) / sr
  const ratio = 2 ** (detune / 1200)
  const out = new Float64Array(n)
  let phase = 0
  let lower = 0
  let upper = 0
  let j = 0
  const at = (table: Float64Array, phase: number) => {
    const i = Math.floor(phase)
    return table[i]! + (phase - i) * (table[i + 1]! - table[i]!)
  }
  for (let i = 0; i < n; i++) {
    const ms = (i * 1000) / sr
    while (j < last && ms >= model.grid[j + 1]!) j++
    const next = Math.min(last, j + 1)
    const mix = next === j ? 0 : (ms - model.grid[j]!) / (model.grid[next]! - model.grid[j]!)
    const a = tables[j]!,
      b = tables[next]!
    let x = at(a, phase) * (1 - mix) + at(b, phase) * mix
    if (detune > 0) {
      const sides = (at(a, lower) + at(a, upper)) * (1 - mix) + (at(b, lower) + at(b, upper)) * mix
      x += 0.238 * sides
    }
    out[i] = x
    phase += step
    lower += step / ratio
    upper += step * ratio
    if (phase >= size) phase -= size
    if (lower >= size) lower -= size
    if (upper >= size) upper -= size
  }
  return out
}

/** Bellows pressure rises gradually over a held note. */
function bellows(out: Float64Array, { p, sr, hold }: VoiceInput) {
  const rate = Math.exp(-1 / (p.swell! * sr))
  let rise = 1
  for (let i = 0; i < out.length; i++) {
    out[i] = out[i]! * (1 - 0.5 * rise)
    rise *= rate
  }
  highpass1(out, 20, sr)
  fadeIn(out, sr, p.attack!)
  release(out, sr, hold, p.release!)
}

/**
 * Octave ranks, not three unison ranks: the Italian Bandoneon Academy describes
 * two reeds tuned in octaves (accademiaitalianadelbandoneon.it/specifiche-tecniche?lang=en).
 * Cottingham, Acoustics of free-reed instruments, Physics Today 64 (2011),
 * doi:10.1063/1.3563819: the reed gates airflow; chambers shape the radiated spectrum.
 * The chamber values and rank balance below are a synthesis design, not measured data.
 */
function bandoneon(v: VoiceInput): Float64Array {
  const { f, vel, p, sr, n } = v
  const out = new Float64Array(n)
  const upper = new Float64Array(n)
  const brightness = p.brightness! * (0.6 + 0.4 * vel)
  addReed(out, f, sr, brightness, p.tone!, p.level! * 0.8)
  addReed(upper, 2 * f * 2 ** (p.detune! / 1200), sr, brightness, p.tone! * 1.4, p.level! * 0.6)
  // Small reeds speak sooner; the upper octave has its own onset before pressure settles.
  fadeIn(out, sr, p.attack! * Math.sqrt(220 / f))
  fadeIn(upper, sr, p.attack! * 0.65 * Math.sqrt(220 / f))
  for (let i = 0; i < n; i++) out[i] = out[i]! + upper[i]!
  biquad(out, 'peak', p.tone!, 1.1, sr, 3 * brightness)
  bellows(out, v)
  return out
}

/** Analysed reed envelopes with procedural symmetric musette sidebands per partial. */
function accordion(v: VoiceInput): Float64Array {
  const { p, sr } = v
  const out = measuredReed('reeds-accordion', v, p.detune!)
  if (p.brightness !== 0.7) biquad(out, 'peak', p.tone!, 0.7, sr, 12 * (p.brightness! - 0.7))
  if (p.tone !== 1900) biquad(out, 'peak', 3000, 0.7, sr, 12 * Math.log2(p.tone! / 1900))
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * ((1.8 * p.level!) / 0.48)
  bellows(out, v)
  return out
}

export const REEDS = {
  accordion: {
    group: 'keys',
    source: 'FreePats Button Accordion HN, Jeff Stauffer, Hohner button accordion (CC0)',
    data: ['reeds-accordion.bin'],
    author: 'GPT 6 Astra high',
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
    render: accordion,
  },
  bandoneon: {
    group: 'keys',
    source: 'published acoustics: James P. Cottingham; Italian Bandoneon Academy',
    author: 'GPT 6 Astra high',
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
    render: bandoneon,
  },
  bagpipe: {
    group: 'winds',
    source: 'IowaSpaceWizard, Great Highland bagpipe chanter and drones (Freesound CC0)',
    data: ['reeds-bagpipe.bin', 'reeds-drones.json'],
    author: 'GPT 6 Astra high',
    range: [67, 81],
    params: {
      brightness: { default: 0.85, min: 0, max: 1, step: 0.01, unit: '' },
      tone: { default: 2400, min: 1200, max: 4000, step: 10, unit: 'Hz' },
      resonance: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
      drone: { default: 0.35, min: 0, max: 1, step: 0.01, unit: '' },
      pitch: { default: 71, min: 48, max: 83, step: 1, unit: '' },
      release: { default: 0.12, min: 0.03, max: 0.8, step: 0.01, unit: 's' },
      level: { default: 0.29, min: 0.1, max: 0.5, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => hold + p.release!,
    render(v) {
      const { hold, p, sr, n } = v
      const out = measuredReed('reeds-bagpipe', v)
      if (p.resonance !== 0.5) biquad(out, 'peak', p.tone!, 1.5, sr, 12 * (p.resonance! - 0.5))
      if (p.tone !== 2400) biquad(out, 'peak', 3000, 0.7, sr, 12 * Math.log2(p.tone! / 2400))
      if (p.brightness !== 0.85) biquad(out, 'peak', 5000, 0.7, sr, 12 * (p.brightness! - 0.85))
      for (let i = 0; i < n; i++) out[i] = out[i]! * ((1.7 * p.level!) / 0.29)
      // Power in 32 harmonic bands of the separately recorded bass and tenor drones.
      const amplitudes = Float64Array.from(
        JSON.parse(new TextDecoder().decode(dataOf('reeds-drones.json'))),
      )
      addHarmonics(out, mtof(p.pitch! - 24), sr, amplitudes, 1.1 * p.level! * p.drone!)
      highpass1(out, 20, sr)
      fadeIn(out, sr, 0.002)
      release(out, sr, hold, p.release!)
      return out
    },
  },
} satisfies Record<string, Voice>
