// SPDX-License-Identifier: Apache-2.0
/** Sitar, koto, guzheng and pipa (docs/spec/music.md, Instrument families). */
import { dataOf } from '../data'
import { excitation, pluck, stringLoop, type PluckedModel } from './commuted'
import type { Random } from '../prng'
import { fadeIn, highpass1, release, type Params, type Voice, type VoiceInput } from './voice'

interface AcousticModel extends PluckedModel {
  bodyBands: number[]
}

const models: Partial<Record<'koto' | 'guzheng' | 'pipa', AcousticModel>> = {}
// One response per instrument; a different note or timbre replaces the previous one.
const responses: Partial<
  Record<'koto' | 'guzheng' | 'pipa', { key: string; samples: Float64Array }>
> = {}
function acousticModel(name: 'koto' | 'guzheng' | 'pipa') {
  return (models[name] ??= JSON.parse(
    new TextDecoder().decode(dataOf(`body-${name}.json`)),
  ) as AcousticModel)
}

/**
 * A procedural bridge/pick response commuted in front of the string. The parameter
 * tables are acoustic estimates (sources and assumptions in tools/analyze/asia.ts),
 * not recording fits. Body resonances keep their frequencies when the note changes.
 */
function acousticPluck(v: VoiceInput, name: 'koto' | 'guzheng' | 'pipa') {
  const { f, midi, sr, n, p, vel, rng, hold } = v
  const model = acousticModel(name)
  const key = [midi, vel, sr, p.body, p.brightness].join('/')
  if (responses[name]?.key !== key) {
    const shaped = {
      ...model,
      bands: model.bands.map((rows) =>
        rows.map((row) => row.map((db, b) => db + 2 * p.body! * model.bodyBands[b]!)),
      ),
      detail: model.detail.map((db) => 2 * p.body! * db),
    }
    responses[name] = {
      key,
      samples: excitation(shaped, midi, vel, sr, Math.round(0.045 * sr), 8 * (p.brightness! - 0.6)),
    }
  }
  const ex = responses[name]!.samples
  const stop = name === 'pipa' ? pipaHold(p, hold) : Math.min(hold, p.decay!)
  const wheel = name === 'pipa' && p.tremolo! > 0
  const drive = new Float64Array(wheel ? n : ex.length + Math.ceil(sr / f))
  // The two wavefronts leaving the pick travel different distances to the bridge.
  const strike = (start: number, gain: number, position: number) => {
    const delay = (sr * position) / f
    const whole = Math.floor(delay)
    const frac = delay - whole
    for (let i = 0; i < ex.length && start + i < drive.length; i++) {
      const reflected =
        (i >= whole ? (1 - frac) * ex[i - whole]! : 0) + (i > whole ? frac * ex[i - whole - 1]! : 0)
      drive[start + i] = drive[start + i]! + gain * (ex[i]! - reflected)
    }
    // Include the last reflected samples so each excitation has zero total area.
    for (let i = ex.length; i < ex.length + whole + 1 && start + i < drive.length; i++) {
      const reflected = (ex[i - whole] ?? 0) * (1 - frac) + (ex[i - whole - 1] ?? 0) * frac
      drive[start + i] = drive[start + i]! - gain * reflected
    }
  }
  strike(0, 1, p.pluckPosition!)
  if (wheel) {
    const interval = sr / p.tremoloRate!
    for (let stroke = 1; stroke * interval < stop * sr; stroke++) {
      // Five fingers have different contact points, strengths and timing. All
      // variation comes from this event, and the same string keeps vibrating.
      const start = Math.round((stroke + 0.035 * (rng.next() - 0.5)) * interval)
      const gain = p.tremolo! * (0.8 + 0.3 * rng.next())
      const position = p.pluckPosition! * (0.92 + 0.16 * rng.next())
      strike(start, gain, position)
    }
  }
  const upper = model.loop.findIndex((row) => row[0]! >= midi)
  const i = upper < 0 ? model.loop.length - 2 : Math.max(0, upper - 1)
  const lo = model.loop[i]!
  const hi = model.loop[i + 1]!
  const mix = Math.max(0, Math.min(1, (midi - lo[0]!) / (hi[0]! - lo[0]!)))
  const value = (k: number) => lo[k]! + mix * (hi[k]! - lo[k]!)
  const defaults = { koto: 2.6, guzheng: 4.4, pipa: 1.3 }
  const t60 = (value(1) * p.decay!) / defaults[name]
  const a = value(2)
  const b = -a + (value(3) + a) * (1.4 - 0.8 * p.brightness!)
  const out = new Float64Array(n)
  const loop = stringLoop(f, sr, t60, a, b)
  pluck(out, loop, drive, Math.round(stop * sr), stringLoop(f, sr, 0.08, a, b).g)
  if (name === 'guzheng' && p.detune! > 0) {
    const second = new Float64Array(n)
    const hz = f * 2 ** (p.detune! / 1200)
    pluck(
      second,
      stringLoop(hz, sr, t60 * 0.72, a, b),
      drive,
      Math.round(stop * sr),
      stringLoop(hz, sr, 0.08, a, b).g,
    )
    for (let j = 0; j < n; j++) out[j] = out[j]! + 0.17 * second[j]!
  }
  highpass1(out, 20, sr)
  fadeIn(out, sr, 0.0005)
  let peak = 0
  for (const sample of out) peak = Math.max(peak, Math.abs(sample))
  const gain = peak > 0 ? 0.75 / peak : 0
  for (let j = 0; j < n; j++) out[j] = out[j]! * gain
  release(out, sr, stop, p.release!)
  return out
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
    source: 'published acoustics: Ando (1986); Coaldrake (2012)',
    data: ['body-koto.json'],
    range: [43, 91],
    params: {
      brightness: { default: 0.6, min: 0, max: 1, step: 0.01, unit: '' },
      decay: { default: 2.6, min: 0.5, max: 6, step: 0.1, unit: 's' },
      release: { default: 0.12, min: 0.03, max: 0.6, step: 0.01, unit: 's' },
      pluckPosition: { default: 0.16, min: 0.04, max: 0.4, step: 0.01, unit: '' },
      body: { default: 0.45, min: 0, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render: (input) => acousticPluck(input, 'koto'),
  },
  guzheng: {
    group: 'plucked',
    author: 'GPT 6.1 Sol xhigh',
    source: 'published acoustics: Zhang et al. (2019); Yang and Tsai (2013)',
    data: ['body-guzheng.json'],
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
    render: (input) => acousticPluck(input, 'guzheng'),
  },
  pipa: {
    group: 'plucked',
    author: 'GPT 6.1 Sol xhigh',
    source: 'published acoustics: Chen and Huang (2011)',
    data: ['body-pipa.json'],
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
    render: (input) => acousticPluck(input, 'pipa'),
  },
} satisfies Record<string, Voice>
