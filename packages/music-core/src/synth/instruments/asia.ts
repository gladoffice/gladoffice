// SPDX-License-Identifier: Apache-2.0
/** Sitar, koto, guzheng and pipa (docs/spec/music.md, Instrument families). */
import { dataOf } from '../data'
import type { Random } from '../prng'
import { modelOf } from '../spectral/models'
import { blend, renderSpectral } from '../spectral/voice'
import { fadeIn, highpass1, release, type Params, type Voice, type VoiceInput } from './voice'

type AsianPluck = 'koto' | 'guzheng' | 'pipa'

/** Measured envelopes carry the body at the defaults; these modes shape its control. */
export interface AsianBody {
  modes: number[][]
  /** Acoustic decay estimates for unrecorded tails and registers. */
  decay: number[][]
  range: [number, number]
  /** Per-key cents removed from the resynthesized string's perceived pitch. */
  first: number
  pitch: number[]
}

const bodies: Partial<Record<AsianPluck, AsianBody>> = {}
const bodyOf = (name: AsianPluck) =>
  (bodies[name] ??= JSON.parse(new TextDecoder().decode(dataOf(`body-${name}.json`))) as AsianBody)

const FIT = {
  koto: { brightness: 0.6, decay: 2.6, body: 0.45, position: 0.16 },
  guzheng: { brightness: 0.85, decay: 4.4, body: 0.3, position: 0.1 },
  pipa: { brightness: 0.95, decay: 1.3, body: 0.25, position: 0.08 },
}

const responseDb = (body: AsianBody, hz: number) =>
  body.modes.reduce((sum, [centre, q, gain]) => {
    const distance = q! * (hz / centre! - centre! / hz)
    return sum + gain! / (1 + distance * distance)
  }, 0)

function registerDecay(body: AsianBody, midi: number) {
  const upper = body.decay.findIndex((row) => row[0]! >= midi)
  if (upper === 0) return body.decay[0]![1]!
  if (upper < 0) return body.decay.at(-1)![1]!
  const a = body.decay[upper - 1]!
  const b = body.decay[upper]!
  return a[1]! + ((midi - a[0]!) / (b[0]! - a[0]!)) * (b[1]! - a[1]!)
}

/**
 * The approved CC0 plucks as harmonic/noise envelopes, not sampled waveforms. Measured
 * string dispersion and two-stage decays survive resynthesis. The fixed body modes
 * colour the body control; outside the measured range their response and the published
 * register-loss estimates guide extrapolation (sources in tools/analyze/asia.ts).
 */
function acousticPluck(v: VoiceInput, name: AsianPluck) {
  const { f, midi, sr, n, p, rng, hold } = v
  const body = bodyOf(name)
  const model = modelOf(`asia-${name}`)
  const fit = FIT[name]
  const note = blend(model, midi, 0)
  const anchor = Math.max(body.range[0], Math.min(body.range[1], midi))
  const anchorHz = f * 2 ** ((anchor - midi) / 12)
  const colour = (hz: number, recordedHz: number) =>
    12 * (p.brightness! - fit.brightness) * Math.max(-1, Math.log2(hz / 1000)) +
    2 * (p.body! - fit.body) * responseDb(body, hz) +
    (anchor === midi ? 0 : responseDb(body, hz) - responseDb(body, recordedHz))
  for (const partial of note.partials) {
    // The measured pluck already contains its comb: only the control's change is added.
    const comb = (at: number) => Math.abs(Math.sin(Math.PI * partial.k * at)) + 0.08
    const position = 20 * Math.log10(comb(p.pluckPosition!) / comb(fit.position))
    const db = colour(f * partial.k, anchorHz * partial.k) + position
    partial.env = partial.env.map((level) => (level <= note.floor ? level : level + db))
    if (name === 'guzheng') {
      partial.beatDb *= p.detune! / 3
      partial.beatHz *= p.detune! / 3
    }
  }
  note.noise = note.noise.map((env, band) =>
    env.map((level) => level + colour(model.bands[band]!, model.bands[band]!)),
  )
  const stop = name === 'pipa' ? pipaHold(p, hold) : Math.min(hold, p.decay!)
  const wheel = name === 'pipa' && p.tremolo! > 0
  const key = Math.max(0, Math.min(body.pitch.length - 1, midi - body.first))
  const lower = Math.floor(key)
  const correction =
    body.pitch[lower]! +
    (key - lower) * (body.pitch[Math.min(lower + 1, body.pitch.length - 1)]! - body.pitch[lower]!)
  const out = renderSpectral(
    model,
    {
      ...v,
      f: f * 2 ** (-correction / 1200),
      hold: wheel ? Math.max(stop, p.decay!) : stop,
      p: {
        decay: (p.decay! / fit.decay) * (registerDecay(body, midi) / registerDecay(body, anchor)),
        release: p.release!,
      },
    },
    Infinity,
    1,
    { note },
  )
  if (wheel) {
    const stroke = out.slice()
    const interval = sr / p.tremoloRate!
    for (let k = 1; k * interval < stop * sr; k++) {
      const at = Math.round((k + 0.035 * (rng.next() - 0.5)) * interval)
      const gain = p.tremolo! * (0.8 + 0.3 * rng.next())
      for (let j = at; j < n; j++) out[j] = out[j]! + gain * stroke[j - at]!
    }
  }
  highpass1(out, 20, sr)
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
    author: 'Claude Opus 5.5 medium',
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
    source:
      'Freesound CC0: zacate, The Koto (#714936, provenance unspecified); Mondschein90, Koto Hit (#175672, DSK Asian DreamZ)',
    data: ['body-koto.json', 'asia-koto.bin'],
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
    source:
      'Freesound CC0: Pufermufin, LOVELY CHINESE GUZHENG PLUCKED (#396868, microphone recording)',
    data: ['body-guzheng.json', 'asia-guzheng.bin'],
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
    source:
      'Freesound CC0: selfdestructbutton, lil pipa riff (#569572, GarageBand); register extrapolation after Chen and Huang (2011)',
    data: ['body-pipa.json', 'asia-pipa.bin'],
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
