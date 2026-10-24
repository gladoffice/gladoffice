// SPDX-License-Identifier: Apache-2.0
/**
 * The original instruments (docs/spec/music.md, Synthesizer), with the classic keyboards
 * rebuilt from modal measurements and published acoustics. Each renders one event, all its
 * pitches, into a mono Float32Array; oscillators use rotation recurrences and envelopes
 * multiply per sample, so no transcendental function runs per sample where it can be
 * avoided.
 */
import type { InstrumentPreset } from '../model'
import type { Random } from './prng'
import { voiceOf } from './instruments/index'
import {
  mtof,
  fadeIn,
  release,
  highpass1,
  type Params,
  type Voice,
  type VoiceInput,
} from './instruments/voice'
import { dataOf } from './data'

export { mtof }

/** Points per cycle of a wavetable; lookups interpolate linearly (error below 1e-6). */
const TABLE = 4096

/** One cycle of Σ amps[k] · sin(2π (k+1) x), plus a guard point. */
function wavetable(amps: number[]): Float64Array {
  const table = new Float64Array(TABLE + 1)
  for (let k = 0; k < amps.length; k++) {
    const a = amps[k]!
    if (!a) continue
    for (let j = 0; j <= TABLE; j++)
      table[j] = table[j]! + a * Math.sin((2 * Math.PI * (k + 1) * j) / TABLE)
  }
  return table
}
const SINE = wavetable([1])

/** The table at `phase` cycles (any real number). */
function look(table: Float64Array, phase: number): number {
  const x = (phase - Math.floor(phase)) * TABLE
  const i = x | 0
  const a = table[i]!
  return a + (x - i) * (table[i + 1]! - a)
}

/** A table of harmonics below Nyquist for fundamental `f`. */
const bandLimited = (amps: number[], f: number, sr: number) =>
  wavetable(amps.slice(0, Math.max(1, Math.ceil(sr / 2 / f) - 1)))

/** How long the event sounds, in seconds, for a note held `hold` seconds. */
export function voiceSeconds(
  preset: InstrumentPreset,
  p: Params,
  hold: number,
  pizz = false,
): number {
  const voice = classicVoice(preset) ?? voiceOf(preset)
  if (voice) return ((pizz && voice.pizzicato) || voice).seconds(p, hold)
  switch (preset) {
    case 'bass':
      return hold * 0.95 + p.release!
    case 'kick':
      return 3.6 / p.decay!
    case 'snare':
      return 6 / p.noiseDecay!
    case 'hat':
      return 5.6 / p.decay!
    default:
      return hold + p.release!
  }
}

/** Adds `amp · sin(2π f t + phase) · e^{-decay t}` to `out` with a rotation recurrence. */
function addPartial(
  out: Float64Array,
  f: number,
  sr: number,
  amp: number,
  decay: number,
  phase = 0,
) {
  if (f >= sr / 2 || amp === 0) return
  const w = (2 * Math.PI * f) / sr
  const cw = Math.cos(w)
  const sw = Math.sin(w)
  let c = Math.cos(phase)
  let s = Math.sin(phase)
  let a = amp
  const k = Math.exp(-decay / sr)
  const n = out.length
  for (let i = 0; i < n; i++) {
    out[i] = out[i]! + a * s
    const nc = c * cw - s * sw
    s = s * cw + c * sw
    c = nc
    a *= k
  }
}

/**
 * Adds `Σ_k amps[k-1] · r^k · sin(k ψ)` for ψ = 2π f t + phase, with `r = e^{-slope t}`
 * (1 when slope is 0): one rotation per sample and the Chebyshev recurrence
 * sin((k+1)ψ) = 2 cos ψ sin(kψ) − sin((k−1)ψ) for the harmonics. Harmonics at or above
 * Nyquist are left out.
 */
function addHarmonics(
  out: Float64Array,
  f: number,
  sr: number,
  amps: number[],
  slope: number,
  phase = 0,
  envelope?: Float64Array,
) {
  const count = Math.min(amps.length, Math.ceil(sr / 2 / f) - 1)
  if (count <= 0) return
  const w = (2 * Math.PI * f) / sr
  const cw = Math.cos(w)
  const sw = Math.sin(w)
  let c = Math.cos(phase)
  let s = Math.sin(phase)
  let r = 1
  const rk = Math.exp(-slope / sr)
  const n = out.length
  for (let i = 0; i < n; i++) {
    const twoC = 2 * c
    let previous = 0
    let current = s
    let rPow = r
    let sum = amps[0]! * rPow * current
    for (let k = 1; k < count; k++) {
      const next = twoC * current - previous
      previous = current
      current = next
      rPow *= r
      sum += amps[k]! * rPow * current
    }
    out[i] = out[i]! + (envelope ? sum * envelope[i]! : sum)
    const nc = c * cw - s * sw
    s = s * cw + c * sw
    c = nc
    r *= rk
  }
}

/** attack ramp × linear release, per sample */
function envelope(
  n: number,
  sr: number,
  attack: number,
  hold: number,
  rel: number,
  decay = 0,
): Float64Array {
  const env = new Float64Array(n)
  const up = Math.max(1, attack * sr)
  const holdN = hold * sr
  const relN = Math.max(1, rel * sr)
  const k = Math.exp(-decay / sr)
  let d = 1
  for (let i = 0; i < n; i++) {
    const tail = i <= holdN ? 1 : Math.max(0, 1 - (i - holdN) / relN)
    env[i] = Math.min(i / up, 1) * tail * d
    d *= k
  }
  return env
}

/**
 * Tine and tone-bar modes with a velocity-dependent pickup harmonic expansion.
 * Pfeifle, DAFx-17, "Real-Time Physical Model of a Wurlitzer and Rhodes Electric Piano":
 * https://www.dafx.de/paper-archive/2017/papers/DAFx17_paper_79.pdf
 * Shear & Wright, NIME 2011, describe the off-axis pickup's even/odd harmonics:
 * https://mat.ucsb.edu/Publications/Shear_Wright_NIME_2011.pdf
 * No usable, unambiguously CC0 tine-piano note corpus was available for fitting.
 */
function epiano({ f, hold, p, sr, n, vel, rng }: VoiceInput): Float64Array {
  const out = new Float64Array(n)
  const rate = p.decay! * (0.45 + 0.55 * (f / 261.6256) ** 0.35)
  // The pickup responds to displacement nonlinearly: its kth harmonic scales with
  // excitation to the kth power and therefore decays faster than the fundamental.
  const drive = p.index! * (0.18 + 0.82 * vel ** 1.5)
  const mode = (hz: number, amp: number, damping: number, phase = 0) =>
    addClassicMode(
      out,
      hz,
      sr,
      [0, ((-damping * n) / sr) * 20 * Math.LOG10E],
      [0, (n / sr) * 1000],
      amp,
      phase,
    )
  mode(f, 0.38, rate)
  mode(f * 1.0007, 0.085, rate * 0.48, 0.1)
  for (let k = 2; k <= 8; k++) {
    const a = (0.45 * (1 - Math.exp(-drive * 0.55)) ** (k - 1)) / Math.sqrt(k)
    mode(f * k, a, rate * k + p.indexDecay! * 0.22 * (k - 1), k % 2 ? 0 : Math.PI / 2)
  }
  // The hard transient excites the cantilever's inharmonic modes; the coupled tone
  // bar is a second, much quieter prong, rather than the old fourth-harmonic sine.
  mode(f * 6.267, p.tine! * (0.2 + 0.4 * vel), 7 + p.indexDecay! * 0.6)
  mode(f * 17.55, p.tine! * 0.14 * vel, 23 + p.indexDecay!)
  let noise = 0
  for (let i = 0; i < Math.min(n, sr * 0.014); i++) {
    noise += 0.2 * (rng.next() * 2 - 1 - noise)
    out[i] = out[i]! + noise * 0.035 * vel * Math.exp(-i / (sr * 0.0025))
  }
  fadeIn(out, sr, 0.0015)
  release(out, sr, hold, p.release!)
  return out
}

function pluck(f: number, hold: number, p: Params, sr: number, n: number): Float64Array {
  const out = new Float64Array(n)
  const count = Math.round(p.harmonics!)
  const amps = Array.from({ length: count }, (_, k) => 1 / (k + 1))
  // e^{-(base + slope k) t} = e^{-base t} · (e^{-slope t})^k
  const env = envelope(n, sr, 0.002, hold, p.release!, p.baseDecay!)
  addHarmonics(out, f, sr, amps, p.decaySlope!, 0, env)
  return out
}

function pad(
  pitches: number[],
  hold: number,
  p: Params,
  sr: number,
  n: number,
  rng: Random,
): Float64Array {
  const out = new Float64Array(n)
  const amps = Array.from({ length: Math.round(p.harmonics!) }, (_, k) => (k + 1) ** -p.rolloff!)
  for (const m of pitches)
    for (const cents of [-p.detune!, p.detune!]) {
      const f = mtof(m) * 2 ** (cents / 1200)
      const table = bandLimited(amps, f, sr)
      // the reference's sin(2π f k t + ph k) is sin(k (2π f t + ph)): one table, offset
      const offset = rng.next()
      const dp = f / sr
      for (let i = 0; i < n; i++) out[i] = out[i]! + look(table, offset + dp * i)
    }
  const env = envelope(n, sr, p.attack!, hold, p.release!)
  for (let i = 0; i < n; i++) out[i] = out[i]! * env[i]!
  return out
}

function bass(f: number, hold: number, p: Params, sr: number, n: number): Float64Array {
  const out = new Float64Array(n)
  const env = envelope(n, sr, 0.006, hold * 0.95, p.release!, p.decay!)
  const dp = f / sr
  let second = 2 * f < sr / 2 ? p.second! : 0
  const secondK = Math.exp(-6 / sr)
  for (let i = 0; i < n; i++) {
    const phase = dp * i
    out[i] = (look(SINE, phase) + second * look(SINE, 2 * phase)) * env[i]!
    second *= secondK
  }
  return out
}

function kick(p: Params, sr: number, n: number): Float64Array {
  const out = new Float64Array(n)
  let phase = 0
  let sweep = p.sweep!
  const sweepK = Math.exp(-p.sweepDecay! / sr)
  let env = 1
  const envK = Math.exp(-p.decay! / sr)
  for (let i = 0; i < n; i++) {
    phase += (2 * Math.PI * (p.pitch! + sweep)) / sr
    out[i] = Math.sin(phase) * env
    sweep *= sweepK
    env *= envK
  }
  return out
}

function snare(p: Params, sr: number, n: number, rng: Random): Float64Array {
  const out = new Float64Array(n)
  addPartial(out, p.tone!, sr, p.body!, p.toneDecay!)
  let previous = 0
  let env = p.noise!
  const envK = Math.exp(-p.noiseDecay! / sr)
  for (let i = 0; i < n; i++) {
    const x = rng.gaussian()
    out[i] = out[i]! + (x - previous) * 0.5 * env
    previous = x
    env *= envK
  }
  return out
}

function hat(p: Params, sr: number, n: number, rng: Random): Float64Array {
  const out = new Float64Array(n)
  let x1 = 0
  let d1 = 0
  let env = p.level!
  const envK = Math.exp(-p.decay! / sr)
  for (let i = 0; i < n; i++) {
    const x = rng.gaussian()
    const d = x - x1
    out[i] = (d - d1) * env
    x1 = x
    d1 = d
    env *= envK
  }
  return out
}

const DRAWBARS: [string, number][] = [
  ['d16', 0.5],
  ['d513', 1.5],
  ['d8', 1],
  ['d4', 2],
  ['d223', 3],
  ['d2', 4],
  ['d135', 5],
  ['d113', 6],
  ['d1', 8],
]

export interface ClassicMode {
  ratio: number
  /** dB amplitudes on the model's millisecond grid; no waveform samples. */
  env: number[]
}
export interface ClassicModel {
  version: 1
  grid: number[]
  notes: { midi: number; velocity: number; modes: ClassicMode[] }[]
}
const classicModels = new WeakMap<Uint8Array, ClassicModel>()

/** Decode the on-demand parameter file, caching by its actual bytes. */
export function classicModel(preset: 'organ' | 'bell'): ClassicModel {
  const bytes = dataOf(`classic-${preset}.json`)
  let model = classicModels.get(bytes)
  if (!model) {
    model = JSON.parse(new TextDecoder().decode(bytes)) as ClassicModel
    if (model.version !== 1 || !model.notes.length || model.grid[0] !== 0)
      throw new Error(`Invalid classic ${preset} model`)
    classicModels.set(bytes, model)
  }
  return model
}

/** Adjacent recorded pitches and dynamics; modal oscillators crossfade in amplitude. */
function classicBlend(model: ClassicModel, midi: number, vel: number) {
  const dynamics = [...new Set(model.notes.map((n) => n.velocity))].sort((a, b) => a - b)
  const high = dynamics.find((v) => v >= vel) ?? dynamics.at(-1)!
  const low = [...dynamics].reverse().find((v) => v <= vel) ?? dynamics[0]!
  const dyn = low === high ? 0 : (vel - low) / (high - low)
  return (
    low === high
      ? [[low, 1]]
      : [
          [low, 1 - dyn],
          [high, dyn],
        ]
  ).flatMap(([velocity, weight]) => {
    const notes = model.notes.filter((n) => n.velocity === velocity).sort((a, b) => a.midi - b.midi)
    const a = [...notes].reverse().find((n) => n.midi <= midi) ?? notes[0]!
    const b = notes.find((n) => n.midi >= midi) ?? notes.at(-1)!
    const mix = a === b ? 0 : (midi - a.midi) / (b.midi - a.midi)
    return a === b
      ? [{ note: a, weight: weight! }]
      : [
          { note: a, weight: weight! * (1 - mix) },
          { note: b, weight: weight! * mix },
        ]
  })
}

/** Modal oscillator with a measured, exponentially interpolated amplitude envelope. */
function addClassicMode(
  out: Float64Array,
  hz: number,
  sr: number,
  env: number[],
  grid: number[],
  gain: number,
  phase: number,
  timeScale = 1,
) {
  if (hz >= sr * 0.48 || gain === 0) return
  const w = (2 * Math.PI * hz) / sr
  const cw = Math.cos(w)
  let at = 0
  for (let j = 0; j < grid.length; j++) {
    const start = (Math.min(grid[j]!, 40) + Math.max(0, grid[j]! - 40) * timeScale) / 1000
    const end =
      j + 1 < grid.length
        ? (Math.min(grid[j + 1]!, 40) + Math.max(0, grid[j + 1]! - 40) * timeScale) / 1000
        : out.length / sr
    const to = Math.min(out.length, Math.round(end * sr))
    const db = env[j]!
    const slope = j + 1 < grid.length ? (env[j + 1]! - db) / (end - start) : 0
    const amp = gain * 10 ** (db / 20)
    const decay = Math.exp((slope * Math.LN10) / 20 / sr)
    // A damped second-order resonator needs two multiplies per sample. Reset its
    // state from the analytic phase at each envelope breakpoint to avoid drift.
    const a = 2 * decay * cw
    const b = decay * decay
    let y = amp * Math.sin(phase + w * at)
    let previous = (amp / decay) * Math.sin(phase + w * (at - 1))
    for (; at < to; at++) {
      out[at] = out[at]! + y
      const next = a * y - b * previous
      previous = y
      y = next
    }
    if (at === out.length) break
  }
}

function organ({ f, midi, hold, p, sr, n, rng }: VoiceInput): Float64Array {
  const out = new Float64Array(n)
  // The B-3's 91 wheels span C1-F#8; contacts outside them repeat an octave.
  // Hammond service manual, tone-generator and manual wiring diagrams:
  // https://www.hammondclub.nl/db/upload/documents/Manuals/Hammond_B3_Service_Manual.pdf
  const wheel = (hz: number) => {
    while (hz < mtof(24)) hz *= 2
    while (hz > mtof(114)) hz /= 2
    return hz
  }
  const gains = DRAWBARS.map(([name]) => (p[name]! === 0 ? 0 : 10 ** (((p[name]! - 8) * 3) / 20)))
  const total = gains.reduce((s, v) => s + v, 0)
  if (total === 0) return out
  const model = classicModel('organ')
  const blend = classicBlend(model, midi, 0.6)
  // Blend amplitudes before synthesis: two random-phase copies of the same wheel
  // would cancel each other between reference pitches and waste half the CPU.
  const levels = (ratio: number, fallback = false) =>
    model.grid.map((_, j) => {
      let amplitude = 0
      for (const { note, weight } of blend) {
        const mode = note.modes.find((m) => m.ratio === ratio)
        const reference = mode ?? (fallback ? note.modes.find((m) => m.ratio === 1) : undefined)
        if (reference) amplitude += weight * (mode ? 1 : 0.7) * 10 ** (reference.env[j]! / 20)
      }
      return 20 * Math.log10(amplitude || 1e-8)
    })
  // Each drawbar is still an independent rank. The measured first three ranks include
  // the speaker's register-dependent balance; other ranks use that speaker response.
  for (let rank = 0; rank < DRAWBARS.length; rank++) {
    const ratio = DRAWBARS[rank]![1]
    const gain = gains[rank]!
    if (!gain) continue
    addClassicMode(
      out,
      wheel(f * ratio),
      sr,
      levels(ratio, true),
      model.grid,
      gain,
      rng.next() * 2 * Math.PI,
    )
    // Quiet adjacent-wheel leakage tracks the selected rank and disappears at zero.
    addClassicMode(
      out,
      wheel(f * ratio * 2 ** (7 / 12)),
      sr,
      [0],
      [0],
      gain * 0.0015,
      rng.next() * 2 * Math.PI,
    )
  }
  // Measured quiet distortion and crosstalk outside the selected drawbar ranks.
  const residual = (gains[2]! + gains[3]! + gains[4]!) / 3
  const ratios = [...new Set(blend.flatMap(({ note }) => note.modes.map((m) => m.ratio)))]
  for (const ratio of ratios) {
    if (ratio >= 1 && ratio <= 3) continue
    addClassicMode(
      out,
      f * ratio,
      sr,
      levels(ratio),
      model.grid,
      residual,
      rng.next() * 2 * Math.PI,
    )
  }
  // Slow rotor amplitude and Doppler modulation, from the actual speaker recording.
  const delay = Math.round(sr * 0.00022)
  const dry = out.slice()
  for (let i = 0; i < n; i++) {
    const rotor = Math.sin((2 * Math.PI * 0.8 * i) / sr)
    const pos = i - delay * (1 + rotor)
    const j = Math.floor(pos)
    const shifted = j < 0 ? 0 : dry[j]! + (pos - j) * ((dry[j + 1] ?? dry[j]!) - dry[j]!)
    out[i] = ((0.8 * dry[i]! + 0.2 * shifted) * (1 + 0.07 * rotor)) / Math.max(1, total / 3)
  }
  // Band-limited contact noise, gated by the drawbars, is not a pitched percussion stop.
  let click = 0
  for (let i = 0; i < Math.min(n, sr * 0.012); i++) {
    click += 0.35 * (rng.next() * 2 - 1 - click)
    out[i] = out[i]! + click * 0.018 * Math.min(1, total) * Math.exp(-i / (sr * 0.002))
  }
  fadeIn(out, sr, p.attack!)
  release(out, sr, hold, p.release!)
  return out
}

function bell({ f, midi, hold, p, sr, n, vel, rng }: VoiceInput): Float64Array {
  const out = new Float64Array(n)
  const model = classicModel('bell')
  for (const { note, weight } of classicBlend(model, midi, vel)) {
    for (const mode of note.modes) {
      const ratio = mode.ratio < 1 ? mode.ratio : 1 + ((mode.ratio - 1) * p.ratio!) / 3.5
      const bright = Math.max(0, Math.min(1, (mode.ratio - 0.5) / 6))
      const gain = weight * 2 ** ((p.index! - 4) * bright * 0.22)
      const timeScale = 1.5 / Math.max(0.001, p.decay!) / (1 + (p.indexDecay! - 2) * bright * 0.15)
      addClassicMode(
        out,
        f * ratio,
        sr,
        mode.env,
        model.grid,
        gain,
        rng.next() * 2 * Math.PI,
        timeScale,
      )
    }
  }
  highpass1(out, 30, sr)
  fadeIn(out, sr, 0.001)
  release(out, sr, hold, p.release!)
  return out
}

/** PolyBLEP: the band-limited step correction at a discontinuity. */
function blep(t: number, dt: number): number {
  if (t < dt) {
    const x = t / dt
    return x + x - x * x - 1
  }
  if (t > 1 - dt) {
    const x = (t - 1) / dt
    return x * x + x + x + 1
  }
  return 0
}

function lowpass(out: Float64Array, cutoff: number, sr: number) {
  const a = 1 - Math.exp((-2 * Math.PI * Math.min(cutoff, sr * 0.45)) / sr)
  let y = 0
  for (let i = 0; i < out.length; i++) {
    y += a * (out[i]! - y)
    out[i] = y
  }
}

function squareLead(f: number, hold: number, p: Params, sr: number, n: number): Float64Array {
  const out = new Float64Array(n)
  let phase = 0
  const width = p.width!
  const vibrato = (2 * Math.PI * p.vibratoRate!) / sr
  for (let i = 0; i < n; i++) {
    const dt = (f * 2 ** ((p.vibratoDepth! / 1200) * Math.sin(vibrato * i))) / sr
    let v = phase < width ? 1 : -1
    v += blep(phase, dt)
    v -= blep((phase - width + 1) % 1, dt)
    out[i] = v * 0.5
    phase += dt
    if (phase >= 1) phase -= 1
  }
  lowpass(out, p.cutoff!, sr)
  const env = envelope(n, sr, p.attack!, hold, p.release!)
  for (let i = 0; i < n; i++) out[i] = out[i]! * env[i]!
  return out
}

function stringPad(
  f: number,
  hold: number,
  p: Params,
  sr: number,
  n: number,
  rng: Random,
): Float64Array {
  const out = new Float64Array(n)
  const voices = Math.max(1, Math.round(p.voices!))
  for (let v = 0; v < voices; v++) {
    const cents = voices === 1 ? 0 : -p.detune! + (2 * p.detune! * v) / (voices - 1)
    const dt = (f * 2 ** (cents / 1200)) / sr
    let phase = rng.next()
    for (let i = 0; i < n; i++) {
      out[i] = out[i]! + (2 * phase - 1 - blep(phase, dt)) / voices
      phase += dt
      if (phase >= 1) phase -= 1
    }
  }
  lowpass(out, p.cutoff!, sr)
  const env = envelope(n, sr, p.attack!, hold, p.release!)
  for (let i = 0; i < n; i++) out[i] = out[i]! * 0.5 * env[i]!
  return out
}

/**
 * One event: every pitch, summed and divided by their count (the reference's pad), at
 * velocity `vel`. Drums ignore the pitch.
 */
export function renderVoice(
  preset: InstrumentPreset,
  p: Params,
  pitches: number[],
  hold: number,
  vel: number,
  sr: number,
  rng: Random,
  context?: import('./instruments/voice').VoiceContext,
): Float64Array {
  const n = Math.max(1, Math.ceil(voiceSeconds(preset, p, hold, !!context?.pizz) * sr))
  const voice = classicVoice(preset) ?? voiceOf(preset)
  if (voice) return renderFamilyVoice(voice, p, pitches, hold, vel, sr, n, rng, context)
  let out: Float64Array
  switch (preset) {
    case 'kick':
      out = kick(p, sr, n)
      break
    case 'snare':
      out = snare(p, sr, n, rng)
      break
    case 'hat':
      out = hat(p, sr, n, rng)
      break
    case 'pad':
      out = pad(pitches, hold, p, sr, n, rng)
      break
    default: {
      out = new Float64Array(n)
      for (const m of pitches) {
        const f = mtof(m)
        const one =
          preset === 'pluck'
            ? pluck(f, hold, p, sr, n)
            : preset === 'bass'
              ? bass(f, hold, p, sr, n)
              : preset === 'squareLead'
                ? squareLead(f, hold, p, sr, n)
                : stringPad(f, hold, p, sr, n, rng)
        for (let i = 0; i < n; i++) out[i] = out[i]! + one[i]!
      }
    }
  }
  const scale =
    vel /
    (preset === 'kick' || preset === 'snare' || preset === 'hat' ? 1 : Math.max(1, pitches.length))
  if (scale !== 1) for (let i = 0; i < n; i++) out[i] = out[i]! * scale
  return out
}

/** A family voice (instruments/): drums render once, pitched voices once per pitch. */
function renderFamilyVoice(
  voice: NonNullable<ReturnType<typeof voiceOf>>,
  p: Params,
  pitches: number[],
  hold: number,
  vel: number,
  sr: number,
  n: number,
  rng: Random,
  context?: import('./instruments/voice').VoiceContext,
): Float64Array {
  const list = voice.drum ? [pitches[0] ?? 60] : pitches
  const out = new Float64Array(n)
  for (const midi of list) {
    const render = (context?.pizz && voice.pizzicato?.render) || voice.render
    const one = render({ f: mtof(midi), midi, hold, vel, p, sr, n, rng, ...context })
    const len = Math.min(n, one.length)
    for (let i = 0; i < len; i++) out[i] = out[i]! + one[i]!
  }
  const scale = vel / Math.max(1, list.length)
  if (scale !== 1) for (let i = 0; i < n; i++) out[i] = out[i]! * scale
  return out
}

/** The three original keyboard presets, retaining their saved parameter vocabulary. */
export const CLASSIC_KEYS = {
  epiano: {
    group: 'keys',
    author: 'GPT 6.1 Sol xhigh',
    source: 'published acoustics: Florian Pfeifle; Shear and Wright',
    data: [],
    range: [21, 108],
    params: {
      index: { default: 1.6, min: 0, max: 8, step: 0.05 },
      indexDecay: { default: 4, min: 0, max: 40, step: 0.1 },
      decay: { default: 1.4, min: 0, max: 20, step: 0.05 },
      release: { default: 0.35, min: 0.01, max: 5, step: 0.01, unit: 's' },
      tine: { default: 0.06, min: 0, max: 1, step: 0.01 },
    },
    seconds: (p: Params, hold: number) => hold + p.release!,
    render: epiano,
  },
  organ: {
    group: 'keys',
    author: 'GPT 6.1 Sol xhigh',
    source: 'hammondman, real tonewheel organ with slow rotary speaker (CC0)',
    data: ['classic-organ.json'],
    range: [24, 96],
    params: {
      d16: { default: 0, min: 0, max: 8, step: 1 },
      d513: { default: 0, min: 0, max: 8, step: 1 },
      d8: { default: 8, min: 0, max: 8, step: 1 },
      d4: { default: 8, min: 0, max: 8, step: 1 },
      d223: { default: 8, min: 0, max: 8, step: 1 },
      d2: { default: 0, min: 0, max: 8, step: 1 },
      d135: { default: 0, min: 0, max: 8, step: 1 },
      d113: { default: 0, min: 0, max: 8, step: 1 },
      d1: { default: 0, min: 0, max: 8, step: 1 },
      attack: { default: 0.01, min: 0.001, max: 2, step: 0.001, unit: 's' },
      release: { default: 0.08, min: 0.01, max: 3, step: 0.01, unit: 's' },
    },
    seconds: (p: Params, hold: number) => hold + p.release!,
    render: organ,
  },
  bell: {
    group: 'keys',
    author: 'GPT 6.1 Sol xhigh',
    source: 'Versilian Studios VCSL, Tubular Bells 1 (CC0)',
    data: ['classic-bell.json'],
    range: [48, 108],
    params: {
      ratio: { default: 3.5, min: 0.5, max: 12, step: 0.01 },
      index: { default: 4, min: 0, max: 16, step: 0.1 },
      indexDecay: { default: 2, min: 0, max: 40, step: 0.1 },
      decay: { default: 1.5, min: 0, max: 20, step: 0.05 },
      release: { default: 1, min: 0.01, max: 8, step: 0.01, unit: 's' },
    },
    seconds: (p: Params, hold: number) => hold + p.release!,
    render: bell,
  },
} satisfies Record<string, Voice>

const classicVoice = (preset: string): Voice | undefined =>
  (CLASSIC_KEYS as Record<string, Voice>)[preset]
