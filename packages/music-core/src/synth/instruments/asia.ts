// SPDX-License-Identifier: Apache-2.0
/** Sitar, koto, guzheng and pipa (docs/spec/music.md, Instrument families). */
import type { Random } from '../prng'
import { biquad, fadeIn, highpass1, pluckedString, release, type Params, type Voice } from './voice'

/** A pick's displacement spectrum, with its position's comb and a firmer high-velocity attack. */
function excitation(f: number, sr: number, p: Params, vel: number, rng: Random) {
  const size = Math.max(4, Math.floor(sr / f))
  const out = new Float64Array(size)
  const position = p.pluckPosition!
  const power = 2.5 - p.brightness! * (0.6 + 0.3 * vel)
  const count = Math.min(Math.floor(size / 2), Math.ceil((sr * 0.45) / f) - 1)
  for (let harmonic = 1; harmonic <= count; harmonic++) {
    const amp =
      Math.sin(Math.PI * harmonic * position) / (Math.sin(Math.PI * position) * harmonic ** power)
    const angle = (2 * Math.PI * harmonic) / size
    const cw = Math.cos(angle)
    const sw = Math.sin(angle)
    const phase = harmonic === 1 ? 0 : (rng.next() - 0.5) * p.brightness!
    let c = Math.cos(phase)
    let s = Math.sin(phase)
    for (let i = 0; i < size; i++) {
      out[i] = out[i]! + amp * s
      const next = c * cw - s * sw
      s = s * cw + c * sw
      c = next
    }
  }
  let peak = 0
  for (const value of out) peak = Math.max(peak, Math.abs(value))
  for (let i = 0; i < size; i++) out[i] = (out[i]! * 0.55) / peak
  return out
}

/** The loss filter darkens the upper modes without choking the highest playable string. */
function string(out: Float64Array, f: number, sr: number, p: Params, vel: number, rng: Random) {
  const loss = 0.06 * (1 - 0.9 * p.brightness!) * Math.min(1, 260 / f)
  pluckedString(out, f, sr, excitation(f, sr, p, vel, rng), p.decay!, loss)
}

/** Two broad wooden soundboard resonances, rather than another independently pitched oscillator. */
function soundboard(out: Float64Array, sr: number, body: number) {
  biquad(out, 'peak', 620, 0.8, sr, 3 * body)
  biquad(out, 'peak', 1800, 1.1, sr, 2 * body)
}

/**
 * Sitar partials, fitted to nine plucks from a CC0 Freesound field recording (jonsept
 * #418063) and one from another sitar (#42192): per half octave from 100 Hz, a harmonic's
 * level 30 ms after the pluck (dB re the note's total) and its decay (dB/s). Both started
 * as the medians over the measured partials and were then moved by a search on the
 * realism score (tools/analyze/score.ts), levels by at most 8 dB and decays by at most a
 * factor of two. The jawari bridge keeps the partials up to 2-3 kHz strong and long-lived
 * (Burridge et al., Valette: the curved bridge feeds energy upwards each time the string
 * grazes it); above that they fall steeply and die several times faster.
 */
const SITAR_LEVEL = [
  6.7, -11, -29.2, -6.5, -3.9, 5.6, -11.3, -24, -21.4, -27.9, -36.5, -46.5, -54.1, -57.2, -60,
]
const SITAR_DECAY = [6.5, 7.2, 6.5, 9.5, 13.3, 13.2, 12.4, 12.2, 16.1, 14, 23, 29, 36, 35.5, 41]
/** the defaults the tables were measured at */
const SITAR_FIT = { brightness: 0.7, decay: 5.5, buzz: 0.65, pluckPosition: 0.12, vel: 0.6 }

const halfOctaves = (table: readonly number[], hz: number) => {
  const x = Math.max(0, Math.min(table.length - 1, 2 * Math.log2(hz / 100)))
  const i = Math.min(table.length - 2, Math.floor(x))
  return table[i]! + (x - i) * (table[i + 1]! - table[i]!)
}

/**
 * The plucked string as decaying harmonics at the fitted levels. Brightness and velocity
 * tilt them above 1 kHz, buzz (the jawari) raises or lowers everything above 1 kHz by up to
 * 24 dB, pluck position combs them and decay stretches the fitted decay times.
 */
function sitarString(
  out: Float64Array,
  f: number,
  sr: number,
  p: Params,
  vel: number,
  rng: Random,
) {
  const top = Math.min(16000, sr * 0.45)
  const comb = (k: number, at: number) => Math.abs(Math.sin(Math.PI * k * at)) + 0.05
  for (let k = 1; k <= 64 && k * f < top; k++) {
    const hz = k * f
    const octaves = Math.max(0, Math.log2(hz / 1000))
    const shelf = Math.min(1, octaves / 1.5)
    const level =
      halfOctaves(SITAR_LEVEL, hz) +
      octaves * (10 * (p.brightness! - SITAR_FIT.brightness) + 6 * (vel - SITAR_FIT.vel)) +
      24 * (p.buzz! - SITAR_FIT.buzz) * shelf +
      20 * Math.log10(comb(k, p.pluckPosition!) / comb(k, SITAR_FIT.pluckPosition))
    if (level < -65) continue
    const rate = (halfOctaves(SITAR_DECAY, hz) * SITAR_FIT.decay) / p.decay!
    const fall = 10 ** (-rate / 20 / sr)
    const w = (2 * Math.PI * hz) / sr
    const cw = Math.cos(w)
    const sw = Math.sin(w)
    const phase = 2 * Math.PI * rng.next()
    let c = Math.cos(phase)
    let s = Math.sin(phase)
    let a = 0.5 * 10 ** (level / 20)
    // until it is 70 dB below the note
    const end = Math.min(out.length, Math.ceil(((level + 70) / rate) * sr) + 1)
    for (let i = 0; i < end; i++) {
      out[i] = out[i]! + a * s
      const next = c * cw - s * sw
      s = s * cw + c * sw
      c = next
      a *= fall
    }
  }
}

/** Quiet tarab resonators are driven by the main string and continue after its damper closes. */
function sympathetic(out: Float64Array, main: Float64Array, f: number, sr: number, p: Params) {
  for (const ratio of [1, 1.5, 2, 3, 4]) {
    if (f * ratio >= sr * 0.45) continue
    const w = (2 * Math.PI * f * ratio) / sr
    const r = Math.exp((-3 * Math.LN10) / (sr * p.decay! * (1 + p.sympathetic!)))
    const cw = r * Math.cos(w)
    const sw = r * Math.sin(w)
    const coupling = 1.5 * (1 - r)
    let c = 0
    let s = 0
    for (let i = 0; i < out.length; i++) {
      const next = c * cw - s * sw + coupling * main[i]!
      s = s * cw + c * sw
      c = next
      out[i] = out[i]! + p.sympathetic! * s
    }
  }
}

/** Repeated plucks replenish the string while held, with room for release below ten seconds. */
const pipaHold = (p: Params, hold: number) => Math.min(hold, p.tremolo! > 0 ? 8 : p.decay!)

export const ASIA = {
  sitar: {
    group: 'plucked',
    author: 'Claude Opus 5.5',
    source:
      'Freesound CC0 recordings: "Raw Sitar Hits" by jonsept (#418063) and a sitar string by #42192',
    range: [48, 84],
    params: {
      brightness: { default: 0.7, min: 0, max: 1, step: 0.01, unit: '' },
      decay: { default: 5.5, min: 1, max: 7, step: 0.1, unit: 's' },
      release: { default: 0.16, min: 0.03, max: 0.6, step: 0.01, unit: 's' },
      pluckPosition: { default: 0.12, min: 0.04, max: 0.4, step: 0.01, unit: '' },
      buzz: { default: 0.65, min: 0, max: 1, step: 0.01, unit: '' },
      sympathetic: { default: 0.3, min: 0, max: 1, step: 0.01, unit: '' },
      drone: { default: 0, min: 0, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release! + (p.sympathetic! * p.decay!) / 3,
    render({ f, hold, vel, p, sr, n, rng }) {
      const main = new Float64Array(n)
      sitarString(main, f, sr, p, vel, rng)
      if (p.drone! > 0) {
        const drone = new Float64Array(n)
        sitarString(drone, f * 2, sr, p, vel, rng)
        for (let i = 0; i < n; i++) main[i] = main[i]! + 0.15 * p.drone! * drone[i]!
      }
      const stop = Math.min(hold, p.decay!)
      fadeIn(main, sr, 0.002)
      release(main, sr, stop, p.release!)
      const out = main.slice()
      if (p.sympathetic! > 0) sympathetic(out, main, f, sr, p)
      highpass1(out, 20, sr)
      fadeIn(out, sr, 0.002)
      release(out, sr, stop, p.release! + (p.sympathetic! * p.decay!) / 3)
      return out
    },
  },
  koto: {
    group: 'plucked',
    author: 'GPT 6.1 Sol xhigh',
    range: [43, 91],
    params: {
      brightness: { default: 0.6, min: 0, max: 1, step: 0.01, unit: '' },
      decay: { default: 2.6, min: 0.5, max: 6, step: 0.1, unit: 's' },
      release: { default: 0.12, min: 0.03, max: 0.6, step: 0.01, unit: 's' },
      pluckPosition: { default: 0.16, min: 0.04, max: 0.4, step: 0.01, unit: '' },
      body: { default: 0.45, min: 0, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render({ f, hold, vel, p, sr, n, rng }) {
      // A picked silk/poly string radiates through a broad wooden soundboard.
      const out = new Float64Array(n)
      string(out, f, sr, p, vel, rng)
      soundboard(out, sr, p.body!)
      highpass1(out, 20, sr)
      fadeIn(out, sr, 0.002)
      release(out, sr, Math.min(hold, p.decay!), p.release!)
      return out
    },
  },
  guzheng: {
    group: 'plucked',
    author: 'GPT 6.1 Sol xhigh',
    range: [38, 91],
    params: {
      brightness: { default: 0.85, min: 0, max: 1, step: 0.01, unit: '' },
      decay: { default: 4.4, min: 1, max: 8, step: 0.1, unit: 's' },
      release: { default: 0.18, min: 0.03, max: 0.8, step: 0.01, unit: 's' },
      pluckPosition: { default: 0.1, min: 0.04, max: 0.4, step: 0.01, unit: '' },
      body: { default: 0.3, min: 0, max: 1, step: 0.01, unit: '' },
      detune: { default: 3, min: 0, max: 8, step: 0.1, unit: 'cents' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render({ f, hold, vel, p, sr, n, rng }) {
      // Two nearby waveguide polarizations give the metal-nylon string a shimmering attack.
      const out = new Float64Array(n)
      const shimmer = new Float64Array(n)
      string(out, f, sr, p, vel, rng)
      string(shimmer, f * 2 ** (p.detune! / 1200), sr, p, vel, rng)
      const fall = Math.exp((-3 * Math.LN10) / (sr * p.decay!))
      let a = 0.2
      for (let i = 0; i < n; i++) {
        out[i] = out[i]! + a * shimmer[i]!
        a *= fall
      }
      soundboard(out, sr, p.body!)
      highpass1(out, 20, sr)
      fadeIn(out, sr, 0.002)
      release(out, sr, Math.min(hold, p.decay!), p.release!)
      return out
    },
  },
  pipa: {
    group: 'plucked',
    author: 'GPT 6.1 Sol xhigh',
    range: [45, 89],
    params: {
      brightness: { default: 0.95, min: 0, max: 1, step: 0.01, unit: '' },
      decay: { default: 1.3, min: 0.4, max: 4, step: 0.1, unit: 's' },
      release: { default: 0.08, min: 0.02, max: 0.5, step: 0.01, unit: 's' },
      pluckPosition: { default: 0.08, min: 0.04, max: 0.4, step: 0.01, unit: '' },
      body: { default: 0.25, min: 0, max: 1, step: 0.01, unit: '' },
      tremolo: { default: 0, min: 0, max: 1, step: 0.01, unit: '' },
      tremoloRate: { default: 14, min: 5, max: 24, step: 0.5, unit: 'Hz' },
    },
    seconds: (p, hold) => pipaHold(p, hold) + p.release!,
    render({ f, hold, vel, p, sr, n, rng }) {
      // A short fingernail pluck; lunzhi adds repeated copies of its decaying waveguide response.
      const pluck = new Float64Array(n)
      string(pluck, f, sr, p, vel, rng)
      soundboard(pluck, sr, p.body!)
      highpass1(pluck, 20, sr)
      fadeIn(pluck, sr, 0.002)
      const out = pluck.slice()
      const stop = pipaHold(p, hold)
      if (p.tremolo! > 0) {
        const interval = sr / p.tremoloRate!
        const gain = p.tremolo! * (1 - Math.exp((-3 * Math.LN10) / (p.decay! * p.tremoloRate!)))
        for (let stroke = 1; stroke * interval < stop * sr; stroke++) {
          const start = Math.round(stroke * interval)
          for (let i = start; i < n; i++) out[i] = out[i]! + gain * pluck[i - start]!
        }
      }
      highpass1(out, 20, sr)
      fadeIn(out, sr, 0.002)
      release(out, sr, stop, p.release!)
      return out
    },
  },
} satisfies Record<string, Voice>
