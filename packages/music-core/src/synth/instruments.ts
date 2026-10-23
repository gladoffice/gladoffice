// SPDX-License-Identifier: Apache-2.0
/**
 * The instruments (docs/spec/music.md, Synthesizer), ported from the reference render
 * (try/music/compose.py) with every constant a parameter. Each renders one event, all its
 * pitches, into a mono Float32Array; oscillators use rotation recurrences and envelopes
 * multiply per sample, so no transcendental function runs per sample where it can be
 * avoided.
 */
import type { InstrumentPreset } from '../model'
import type { Random } from './prng'
import { voiceOf } from './instruments/index'
import { mtof, type Params } from './instruments/voice'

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
export function voiceSeconds(preset: InstrumentPreset, p: Params, hold: number): number {
  const voice = voiceOf(preset)
  if (voice) return voice.seconds(p, hold)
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

function epiano(f: number, hold: number, p: Params, sr: number, n: number): Float64Array {
  const out = new Float64Array(n)
  const env = envelope(n, sr, 0.004, hold, p.release!, p.decay!)
  const dp = f / sr
  let idx = p.index! / (2 * Math.PI)
  const idxK = Math.exp(-p.indexDecay! / sr)
  // the tine: a short fourth harmonic
  let tine = 4 * f < sr / 2 ? p.tine! : 0
  const tineK = Math.exp(-14 / sr)
  for (let i = 0; i < n; i++) {
    const phase = dp * i
    // sin(ψ + I sin ψ), the modulator at the carrier's frequency
    out[i] = (look(SINE, phase + idx * look(SINE, phase)) + tine * look(SINE, 4 * phase)) * env[i]!
    idx *= idxK
    tine *= tineK
  }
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

function organ(f: number, hold: number, p: Params, sr: number, n: number): Float64Array {
  const out = new Float64Array(n)
  const total = DRAWBARS.reduce((sum, [name]) => sum + p[name]!, 0) || 1
  // drawbars are multiples of the 16' sub-octave: one table at f / 2
  const amps: number[] = []
  for (const [name, ratio] of DRAWBARS)
    if (f * ratio < sr / 2) amps[ratio * 2 - 1] = (amps[ratio * 2 - 1] ?? 0) + p[name]! / total
  const table = wavetable(Array.from(amps, (a) => a ?? 0))
  const env = envelope(n, sr, p.attack!, hold, p.release!)
  const dp = f / 2 / sr
  for (let i = 0; i < n; i++) out[i] = look(table, dp * i) * env[i]!
  return out
}

function bell(f: number, hold: number, p: Params, sr: number, n: number): Float64Array {
  const out = new Float64Array(n)
  const dp = f / sr
  const ratio = p.ratio!
  let idx = p.index! / (2 * Math.PI)
  const idxK = Math.exp(-p.indexDecay! / sr)
  const env = envelope(n, sr, 0.002, hold, p.release!, p.decay!)
  for (let i = 0; i < n; i++) {
    const phase = dp * i
    out[i] = look(SINE, phase + idx * look(SINE, phase * ratio)) * env[i]!
    idx *= idxK
  }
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
): Float64Array {
  const n = Math.max(1, Math.ceil(voiceSeconds(preset, p, hold) * sr))
  const voice = voiceOf(preset)
  if (voice) return renderFamilyVoice(voice, p, pitches, hold, vel, sr, n, rng)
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
          preset === 'epiano'
            ? epiano(f, hold, p, sr, n)
            : preset === 'pluck'
              ? pluck(f, hold, p, sr, n)
              : preset === 'bass'
                ? bass(f, hold, p, sr, n)
                : preset === 'organ'
                  ? organ(f, hold, p, sr, n)
                  : preset === 'bell'
                    ? bell(f, hold, p, sr, n)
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
): Float64Array {
  const list = voice.drum ? [pitches[0] ?? 60] : pitches
  const out = new Float64Array(n)
  for (const midi of list) {
    const one = voice.render({ f: mtof(midi), midi, hold, vel, p, sr, n, rng })
    const len = Math.min(n, one.length)
    for (let i = 0; i < len; i++) out[i] = out[i]! + one[i]!
  }
  const scale = vel / Math.max(1, list.length)
  if (scale !== 1) for (let i = 0; i < n; i++) out[i] = out[i]! * scale
  return out
}
