// SPDX-License-Identifier: Apache-2.0
/**
 * The voice engine (docs/spec/music.md, Instrument sounds as data): renders one event of a
 * voice given as data (voice-data.ts), node by node. Engine 1's primitive nodes are the
 * original synthesizer's blocks, so the core presets sound exactly as their code did; a
 * `model:` node runs a built-in model. Oscillators use rotation recurrences and envelopes
 * multiply per sample, so no transcendental function runs per sample where it can be
 * avoided. Deterministic: randomness comes only from the event's `rng`.
 */
import type { InstrumentPreset } from '../model'
import type { Random } from './prng'
import { mtof, type Params, type VoiceContext } from './instruments/voice'
import {
  MODEL_PREFIX,
  NODE_TYPES,
  NOTE_SAMPLE_BUDGET,
  inputsOf,
  liveBuffers,
  modelNode,
  modelOf,
  presetVoice,
  type VoiceData,
  type VoiceValue,
} from './voice-data'

// ── blocks ────────────────────────────────────────────────────────────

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
/** One cycle of a sine, made on first use: a module without top-level work stays out of first opens. */
let sineTable: Float64Array | undefined
const sine = () => (sineTable ??= wavetable([1]))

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

/** Adds `amp · sin(2π f t + phase) · e^{-decay t}` to `out` with a rotation recurrence. */
function addPartial(out: Float64Array, f: number, sr: number, amp: number, decay: number) {
  if (f >= sr / 2 || amp === 0) return
  const w = (2 * Math.PI * f) / sr
  const cw = Math.cos(w)
  const sw = Math.sin(w)
  let c = 1
  let s = 0
  let a = amp
  const k = Math.exp(-decay / sr)
  for (let i = 0; i < out.length; i++) {
    out[i] = out[i]! + a * s
    const nc = c * cw - s * sw
    s = s * cw + c * sw
    c = nc
    a *= k
  }
}

/**
 * Adds `Σ_k amps[k-1] · r^k · sin(k ψ)` for ψ = 2π f t, with `r = e^{-slope t}`: one
 * rotation per sample and the Chebyshev recurrence sin((k+1)ψ) = 2 cos ψ sin(kψ) −
 * sin((k−1)ψ) for the harmonics. Harmonics at or above Nyquist are left out.
 */
function addHarmonics(out: Float64Array, f: number, sr: number, amps: number[], slope: number) {
  const count = Math.min(amps.length, Math.ceil(sr / 2 / f) - 1)
  if (count <= 0) return
  const w = (2 * Math.PI * f) / sr
  const cw = Math.cos(w)
  const sw = Math.sin(w)
  let c = 1
  let s = 0
  let r = 1
  const rk = Math.exp(-slope / sr)
  for (let i = 0; i < out.length; i++) {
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
    out[i] = out[i]! + sum
    const nc = c * cw - s * sw
    s = s * cw + c * sw
    c = nc
    r *= rk
  }
}

/** attack ramp × linear release × exponential decay, per sample */
function envelope(
  n: number,
  sr: number,
  attack: number,
  hold: number,
  rel: number,
  decay: number,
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

/** Unison copies' offsets in cents, spread evenly over ±detune. */
const spread = (copies: number, detune: number, v: number) =>
  copies === 1 ? 0 : -detune + (2 * detune * v) / (copies - 1)

// ── the engine ────────────────────────────────────────────────────────

const valueOf = (v: VoiceValue, p: Params): number => (typeof v === 'number' ? v : p[v.param]!)

/** How long an event sounds, in seconds, for a note held `hold` seconds. */
function voiceDataSeconds(voice: VoiceData, p: Params, hold: number, pizz = false): number {
  const model = modelNode(voice)
  if (model) return ((pizz && model.pizzicato) || model).seconds(p, hold)
  const s = voice.seconds!
  let t: number | undefined
  const add = (x: number) => (t = t === undefined ? x : t + x)
  if (s.hold !== undefined) add(hold * s.hold)
  if (s.plus !== undefined) add(valueOf(s.plus, p))
  if (s.ring !== undefined) add(s.ring / valueOf(s.per!, p))
  return t ?? 0
}

/** the buffers a note of each voice keeps at once (`voiceDataSamples`), counted once */
const notePeaks = new WeakMap<VoiceData, number>()

/**
 * The samples an event renders: its sound's length at `sr`, cut so its buffers stay within
 * `NOTE_SAMPLE_BUDGET` samples (docs/spec/music.md, Instrument sounds as data). The renderer
 * and the score's segment lengths both use it.
 */
export function voiceDataSamples(
  voice: VoiceData,
  p: Params,
  hold: number,
  pizz: boolean,
  sr: number,
): number {
  // the voice's own buffers, the sum of its pitches and a node's working buffer
  let buffers = notePeaks.get(voice)
  if (buffers === undefined) {
    buffers = Math.max(1, ...liveBuffers(voice.nodes)) + 2
    notePeaks.set(voice, buffers)
  }
  const cap = Math.floor(NOTE_SAMPLE_BUDGET / buffers)
  return Math.min(cap, Math.ceil(voiceDataSeconds(voice, p, hold, pizz) * sr))
}

interface Run {
  p: Params
  pitches: number[]
  hold: number
  vel: number
  sr: number
  n: number
  rng: Random
  context: VoiceContext | undefined
}

/** One run of the graph over `run.pitches`: the last node's samples. */
function runGraph(voice: VoiceData, run: Run): Float64Array {
  const { p, pitches, hold, vel, sr, n, rng, context } = run
  const buffers = new Map<string, Float64Array>()
  // a node's samples are dropped after their last reader, so few buffers live at once
  const lastUse = new Map<string, number>()
  voice.nodes.forEach((node, index) => {
    for (const id of inputsOf(node)) lastUse.set(id, index)
  })
  let out: Float64Array = new Float64Array(n)
  voice.nodes.forEach((node, index) => {
    const fields = NODE_TYPES[node.type]?.fields
    const v = (key: string) => {
      const value = node[key] as VoiceValue | undefined
      return value === undefined ? fields![key]!.default! : valueOf(value, p)
    }
    const input = () => buffers.get(node.in as string)!
    switch (node.type) {
      case 'partials': {
        out = new Float64Array(n)
        const rolloff = v('rolloff')
        const amps = Array.from({ length: Math.round(v('count')) }, (_, k) =>
          rolloff === 1 ? 1 / (k + 1) : (k + 1) ** -rolloff,
        )
        for (const m of pitches) addHarmonics(out, mtof(m), sr, amps, v('slope'))
        break
      }
      case 'table': {
        out = new Float64Array(n)
        const rolloff = v('rolloff')
        const amps = Array.from({ length: Math.round(v('count')) }, (_, k) => (k + 1) ** -rolloff)
        const copies = Math.max(1, Math.round(v('unison')))
        for (const m of pitches)
          for (let c = 0; c < copies; c++) {
            const f = mtof(m) * 2 ** (spread(copies, v('detune'), c) / 1200)
            const table = bandLimited(amps, f, sr)
            // the reference's sin(2π f k t + ph k) is sin(k (2π f t + ph)): one table, offset
            const offset = rng.next()
            const dp = f / sr
            for (let i = 0; i < n; i++) out[i] = out[i]! + look(table, offset + dp * i)
          }
        break
      }
      case 'saw': {
        out = new Float64Array(n)
        const copies = Math.max(1, Math.round(v('unison')))
        for (const m of pitches)
          for (let c = 0; c < copies; c++) {
            const dt = (mtof(m) * 2 ** (spread(copies, v('detune'), c) / 1200)) / sr
            let phase = rng.next()
            for (let i = 0; i < n; i++) {
              out[i] = out[i]! + (2 * phase - 1 - blep(phase, dt)) / copies
              phase += dt
              if (phase >= 1) phase -= 1
            }
          }
        break
      }
      case 'pulse': {
        out = new Float64Array(n)
        const width = v('width')
        // the mean of a ±1 pulse: left in, it is silent but steps at every note's start and end
        const offset = 2 * width - 1
        const depth = v('vibratoDepth')
        const vibrato = (2 * Math.PI * v('vibratoRate')) / sr
        for (const m of pitches) {
          const f = mtof(m)
          let phase = 0
          for (let i = 0; i < n; i++) {
            const dt = (f * 2 ** ((depth / 1200) * Math.sin(vibrato * i))) / sr
            let x = phase < width ? 1 : -1
            x += blep(phase, dt)
            x -= blep((phase - width + 1) % 1, dt)
            out[i] = out[i]! + x - offset
            phase += dt
            if (phase >= 1) phase -= 1
          }
        }
        break
      }
      case 'sine': {
        out = new Float64Array(n)
        const ratio = v('ratio')
        const k = Math.exp(-v('fall') / sr)
        const table = sine()
        for (const m of pitches) {
          const f = mtof(m)
          const dp = f / sr
          let gain = ratio * f < sr / 2 ? v('gain') : 0
          for (let i = 0; i < n; i++) {
            out[i] = out[i]! + gain * look(table, ratio * (dp * i))
            gain *= k
          }
        }
        break
      }
      case 'sweep': {
        out = new Float64Array(n)
        const freq = v('freq')
        let sweep = v('sweep')
        const sweepK = Math.exp(-v('sweepDecay') / sr)
        let phase = 0
        for (let i = 0; i < n; i++) {
          phase += (2 * Math.PI * (freq + sweep)) / sr
          out[i] = Math.sin(phase)
          sweep *= sweepK
        }
        break
      }
      case 'partial':
        out = new Float64Array(n)
        addPartial(out, v('freq'), sr, v('gain'), v('decay'))
        break
      case 'noise': {
        out = new Float64Array(n)
        const diff = v('diff')
        const gain = v('gain')
        let x1 = 0
        let d1 = 0
        for (let i = 0; i < n; i++) {
          const x = rng.gaussian()
          const d = x - x1
          out[i] = (diff === 0 ? x : diff === 1 ? d : d - d1) * gain
          x1 = x
          d1 = d
        }
        break
      }
      case 'envelope': {
        const from = input()
        const env = envelope(n, sr, v('attack'), hold * v('hold'), v('release'), v('decay'))
        out = new Float64Array(n)
        for (let i = 0; i < n; i++) out[i] = from[i]! * env[i]!
        break
      }
      case 'decay': {
        const from = input()
        out = new Float64Array(n)
        let a = v('gain')
        const k = Math.exp(-v('rate') / sr)
        for (let i = 0; i < n; i++) {
          out[i] = from[i]! * a
          a *= k
        }
        break
      }
      case 'lowpass': {
        out = Float64Array.from(input())
        const a = 1 - Math.exp((-2 * Math.PI * Math.min(v('cutoff'), sr * 0.45)) / sr)
        let y = 0
        for (let i = 0; i < n; i++) {
          y += a * (out[i]! - y)
          out[i] = y
        }
        break
      }
      case 'gain': {
        const from = input()
        const g = v('gain')
        out = new Float64Array(n)
        for (let i = 0; i < n; i++) out[i] = from[i]! * g
        break
      }
      case 'mix': {
        const [first, ...rest] = (node.in as string[]).map((id) => buffers.get(id)!)
        out = Float64Array.from(first!)
        for (const other of rest) for (let i = 0; i < n; i++) out[i] = out[i]! + other[i]!
        break
      }
      default: {
        // a model node (validated: the only other type a playable voice has)
        const model = modelOf(node.type.slice(MODEL_PREFIX.length))!
        const render = (context?.pizz && model.pizzicato?.render) || model.render
        const midi = pitches[0]!
        out = render({ f: mtof(midi), midi, hold, vel, p, sr, n, rng, ...context })
        // a processor after it reads n samples
        if (out.length !== n && index < voice.nodes.length - 1) {
          const fit = new Float64Array(n)
          fit.set(out.subarray(0, n))
          out = fit
        }
      }
    }
    for (const id of inputsOf(node)) if (lastUse.get(id) === index) buffers.delete(id)
    buffers.set(node.id, out)
  })
  return out
}

/**
 * One event of a voice given as data: every pitch, summed and divided by their count, at
 * velocity `vel` (a drum, `once`, renders one hit and is not divided).
 */
export function renderVoiceData(
  voice: VoiceData,
  p: Params,
  pitches: number[],
  hold: number,
  vel: number,
  sr: number,
  rng: Random,
  context?: VoiceContext,
): Float64Array {
  const n = Math.max(1, voiceDataSamples(voice, p, hold, !!context?.pizz, sr))
  const run = (list: number[]) =>
    runGraph(voice, { p, pitches: list, hold, vel, sr, n, rng, context })
  const model = modelNode(voice)
  const mode = voice.pitches ?? (model?.drum ? 'once' : 'each')
  let out: Float64Array
  let count = 1
  if (model) {
    // a family voice: drums render once, pitched voices once per pitch
    const list = model.drum ? [pitches[0] ?? 60] : pitches
    out = new Float64Array(n)
    for (const midi of list) {
      const one = run([midi])
      const len = Math.min(n, one.length)
      for (let i = 0; i < len; i++) out[i] = out[i]! + one[i]!
    }
    count = list.length
  } else if (mode === 'once') out = run([pitches[0] ?? 60])
  else if (mode === 'chord') {
    out = run(pitches)
    count = pitches.length
  } else {
    out = new Float64Array(n)
    for (const m of pitches) {
      const one = run([m])
      for (let i = 0; i < n; i++) out[i] = out[i]! + one[i]!
    }
    count = pitches.length
  }
  const scale = vel / Math.max(1, count)
  if (scale !== 1) for (let i = 0; i < n; i++) out[i] = out[i]! * scale
  return out
}

/** One event of a preset, as its voice data plays it. */
export const renderVoice = (
  preset: InstrumentPreset,
  p: Params,
  pitches: number[],
  hold: number,
  vel: number,
  sr: number,
  rng: Random,
  context?: VoiceContext,
): Float64Array => renderVoiceData(presetVoice(preset), p, pitches, hold, vel, sr, rng, context)
