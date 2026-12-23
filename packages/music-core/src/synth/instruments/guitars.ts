// SPDX-License-Identifier: Apache-2.0
/** Guitars and electric basses (docs/spec/music.md, Instrument families). */
import { dataOf } from '../data'
import type { ParamSpec } from '../../model'
import { commutedNote, type PluckOptions, type PluckedModel } from './commuted'
import {
  biquad,
  fadeIn,
  highpass1,
  pluckedString,
  release,
  type Params,
  type Voice,
  type VoiceInput,
} from './voice'

/** The measured classical guitar, decoded once from its data file. */
let guitar: PluckedModel | undefined
const measuredGuitar = (): PluckedModel =>
  (guitar ??= JSON.parse(new TextDecoder().decode(dataOf('body-guitar.json'))) as PluckedModel)

/** The acoustic guitars' parameters: the measured instrument at the defaults. */
const ACOUSTIC_PARAMS: Record<string, ParamSpec> = {
  brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
  decay: { default: 1, min: 0.3, max: 2.5, step: 0.05, unit: '' },
  release: { default: 0.15, min: 0.02, max: 1, step: 0.01, unit: 's' },
  pluckPosition: { default: 0, min: 0, max: 0.45, step: 0.01, unit: '' },
}

/** An acoustic guitar note: the measured classical guitar, with `string` changes. */
function acoustic(
  input: VoiceInput,
  string: Pick<PluckOptions, 'tilt' | 'treble'> & { decay: number },
) {
  const { p } = input
  return commutedNote(input, measuredGuitar(), {
    decay: p.decay! * string.decay,
    brightness: 2 * p.brightness! - 1,
    position: p.pluckPosition!,
    tilt: string.tilt,
    treble: string.treble,
    release: p.release!,
    level: 0.75,
  })
}

const acousticSeconds = (p: Params, hold: number) => Math.min(hold, 8) + p.release!

export type ElectricStyle = 'clean' | 'distorted' | 'finger' | 'slap'

/** A band-limited pick impulse pair; its separation gives the pluck-position comb. */
function excitation(
  f: number,
  sr: number,
  position: number,
  brightness: number,
  harmonics: number[],
) {
  const out = new Float64Array(Math.ceil(sr / f))
  const count = Math.floor((sr * 0.42) / f)
  const fundamental = Math.sin(Math.PI * position)
  for (let k = 1; k <= count; k++) {
    const amp =
      (Math.sin(Math.PI * k * position) / (fundamental * k ** (2.8 - 1.2 * brightness))) *
      10 ** ((harmonics[k - 1] ?? 0) / 20)
    const w = (2 * Math.PI * k * f) / sr
    const cw = Math.cos(w)
    const sw = Math.sin(w)
    let c = 1
    let s = 0
    for (let i = 0; i < out.length; i++) {
      out[i] = out[i]! + amp * c
      const next = c * cw - s * sw
      s = s * cw + c * sw
      c = next
    }
  }
  return out
}

/** A magnetic pickup samples the string away from the bridge, cancelling some modes. */
function pickup(out: Float64Array, period: number, position: number) {
  const delay = period * position
  const whole = Math.ceil(delay)
  const fraction = whole - delay
  const gain = 1 / (2 * Math.sin(Math.PI * position))
  for (let i = out.length - 1; i >= whole; i--) {
    const j = i - whole
    const delayed = out[j]! * (1 - fraction) + out[j + 1]! * fraction
    out[i] = (out[i]! - delayed) * gain
  }
  for (let i = 0; i < Math.min(out.length, whole); i++) out[i] = out[i]! * gain
}

/** Unit-velocity calibration, including the cabinet's resonant peaks. */
function normalize(out: Float64Array, level: number) {
  let peak = 0
  for (let i = 0; i < out.length; i++) {
    const value = Math.abs(out[i]!)
    if (value > peak) peak = value
  }
  const gain = peak > 0 ? level / peak : 0
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * gain
}

/** Twofold clipping with a fourth-order cabinet lowpass before decimation. */
function overdrive(out: Float64Array, sr: number, cutoff: number, drive: number) {
  const w = (2 * Math.PI * cutoff) / (2 * sr)
  const cw = Math.cos(w)
  const alpha = Math.sin(w) / Math.SQRT2
  const a0 = 1 + alpha
  const b0 = (1 - cw) / (2 * a0)
  const b1 = 2 * b0
  const a1 = (-2 * cw) / a0
  const a2 = (1 - alpha) / a0
  const bias = 0.08 * drive
  const offset = Math.tanh(bias)
  // A small local tanh table avoids two transcendental calls per output sample.
  const curve = new Float64Array(513)
  for (let i = 0; i < curve.length; i++) curve[i] = Math.tanh(i / 32 - 8)
  let previous = 0
  let x1 = 0
  let x2 = 0
  let y1 = 0
  let y2 = 0
  let z1 = 0
  let z2 = 0
  for (let i = 0; i < out.length; i++) {
    const current = out[i]!
    let filtered = 0
    for (let sub = 0; sub < 2; sub++) {
      const input = (sub === 0 ? (previous + current) / 2 : current) * drive + bias
      const at = (input + 8) * 32
      const j = at | 0
      const x =
        (at <= 0
          ? curve[0]!
          : at >= 512
            ? curve[512]!
            : curve[j]! + (curve[j + 1]! - curve[j]!) * (at - j)) - offset
      const y = b0 * x + b1 * x1 + b0 * x2 - a1 * y1 - a2 * y2
      filtered = b0 * y + b1 * y1 + b0 * y2 - a1 * z1 - a2 * z2
      x2 = x1
      x1 = x
      y2 = y1
      y1 = y
      z2 = z1
      z1 = filtered
    }
    previous = current
    out[i] = filtered
  }
}

/** A tuned electric string, magnetic pickup, and either a pickup or cabinet filter. */
export function renderElectric(
  input: VoiceInput,
  style: ElectricStyle,
  eq: number[] = [],
  harmonics: number[] = [],
  envelope: number[] = [],
): Float64Array {
  const { f, hold, vel, p, sr, n, rng } = input
  const out = new Float64Array(n)
  // an accent lifts the velocity over 1: brighter than 1 the string's loss turns into gain
  const brightness = Math.min(1, p.brightness! * (0.25 + 0.75 * vel))
  const pick = excitation(f, sr, p.pluckPosition!, brightness, harmonics)
  if (style === 'distorted') normalize(pick, 0.7)
  const w = (2 * Math.PI * f) / sr
  // Reserve some loss for the loop gain so the top notes keep their requested sustain.
  const lossLimit = (0.7 * Math.log(1000)) / (f * p.decay! * (1 - Math.cos(w)))
  const damping =
    style === 'finger' ? (p.loopLoss ?? p.damping!) : (p.loopLoss ?? 0.48) * (1 - brightness)
  pluckedString(out, f, sr, pick, p.decay!, Math.min(0.48, damping, lossLimit))
  if (style === 'slap') {
    // Unilateral string/fret contact, reduced to a memoryless displacement barrier.
    // Issanchou et al., Applied Acoustics 129 (2018), 217-228:
    // https://doi.org/10.1016/j.apacoust.2017.07.021
    // This is a signal approximation, not their distributed modal collision solver.
    normalize(out, 0.78)
    const clearance = p.clearance! / Math.max(0.3, vel)
    for (let i = 0; i < n; i++) {
      const contact = Math.max(0, out[i]! - clearance)
      out[i] = out[i]! - contact * p.buzz! * 6
    }
  }
  pickup(out, sr / f, p.pickupPosition!)

  if (style === 'distorted') {
    biquad(out, 'lowpass', p.cutoff! * (0.35 + 0.65 * vel), Math.SQRT1_2, sr)
    overdrive(out, sr, p.cutoff!, p.drive! * (0.4 + 0.6 * vel))
    biquad(out, 'highpass', 80, Math.SQRT1_2, sr)
    biquad(out, 'peak', p.cutoff! * 0.55, 0.85, sr, 8 * brightness)
  } else {
    if (style === 'slap') {
      // A brief thumb impact and string-modulated fret rattle, filtered with the pickup.
      const burst = new Float64Array(Math.min(n, Math.ceil(p.impactSeconds! * sr)))
      const loss = Math.exp(-Math.log(1000) / (p.impactSeconds! * 0.5 * sr))
      let envelope = p.buzz! * vel
      for (let i = 0; i < burst.length; i++) {
        burst[i] = (2 * rng.next() - 1) * envelope * (1 + Math.abs(out[i]!))
        envelope *= loss
      }
      biquad(burst, 'highpass', p.cutoff! * 0.2, Math.SQRT1_2, sr)
      for (let i = 0; i < burst.length; i++) out[i] = out[i]! + burst[i]!
      biquad(out, 'peak', p.cutoff! * 0.12, 0.7, sr, -8 * brightness)
    }
    biquad(
      out,
      'lowpass',
      p.cutoff! * (0.35 + 0.65 * vel),
      style === 'clean' ? p.resonance! : Math.SQRT1_2,
      sr,
    )
  }

  equalize(out, eq, sr)
  if (envelope.length) {
    for (let frame = 0; frame < envelope.length; frame++) {
      const from = Math.round(ELECTRIC_ENVELOPE_TIMES[frame]! * sr)
      const to =
        frame + 1 < envelope.length ? Math.round(ELECTRIC_ENVELOPE_TIMES[frame + 1]! * sr) : n
      let gain = 10 ** (envelope[frame]! / 20)
      const step =
        frame + 1 < envelope.length
          ? 10 ** ((envelope[frame + 1]! - envelope[frame]!) / (20 * (to - from)))
          : 1
      const end = Math.min(n, to)
      for (let i = from; i < end; i++) {
        out[i] = out[i]! * gain
        gain *= step
      }
    }
  }
  highpass1(out, 20, sr)
  fadeIn(out, sr, 0.002)
  normalize(out, 0.78)
  release(out, sr, hold, p.release!)
  return out
}

/** Octave-spaced response fitted to pickup/electronics, or the distorted cabinet. */
export const ELECTRIC_BANDS = [80, 160, 315, 630, 1250, 2500, 5000, 10000]

/** RBJ peak sections in transposed form: b1=a1 saves one multiply per sample. */
function equalize(out: Float64Array, gains: number[], sr: number) {
  for (let band = 0; band < gains.length; band++) {
    if (gains[band] === 0) continue
    const w = (2 * Math.PI * Math.min(ELECTRIC_BANDS[band]!, sr * 0.45)) / sr
    const alpha = Math.sin(w) / 1.7
    const a = 10 ** (gains[band]! / 40)
    const scale = 1 / (1 + alpha / a)
    const b0 = (1 + alpha * a) * scale
    const b1 = -2 * Math.cos(w) * scale
    const b2 = (1 - alpha * a) * scale
    const a2 = (1 - alpha / a) * scale
    let z1 = 0,
      z2 = 0
    for (let i = 0; i < out.length; i++) {
      const x = out[i]!
      const y = b0 * x + z1
      z1 = b1 * (x - y) + z2
      z2 = b2 * x - a2 * y
      out[i] = y
    }
  }
}

/** Time anchors of the measured amplitude correction, in seconds. */
export const ELECTRIC_ENVELOPE_TIMES = [0, 0.03, 0.08, 0.15, 0.3, 0.6, 1, 1.5, 2.2, 3]

export interface ElectricModel {
  /** The exposed controls at the measured sound. */
  defaults: Params
  notes: { midi: number; params: Params; eq: number[]; harmonics: number[]; envelope?: number[] }[]
}

/** Interpolate the fitted string loss, pickup and response between measured registers. */
function electric(
  input: VoiceInput,
  style: ElectricStyle,
  name: 'cleanGuitar' | 'distortionGuitar' | 'fingerBass' | 'slapBass',
): Float64Array {
  const voice: Voice = GUITARS[name]
  const file = voice.data![0]!
  const model: ElectricModel = JSON.parse(new TextDecoder().decode(dataOf(file)))
  const hi = model.notes.findIndex((note) => note.midi >= input.midi)
  const upper = hi < 0 ? model.notes.at(-1)! : model.notes[hi]!
  const lower = hi <= 0 ? upper : model.notes[hi - 1]!
  const t = upper.midi === lower.midi ? 0 : (input.midi - lower.midi) / (upper.midi - lower.midi)
  const mix = (a: number, b: number) => a + (b - a) * t
  const p: Params = { ...input.p }
  for (const key of Object.keys(upper.params)) {
    const fitted = mix(lower.params[key]!, upper.params[key]!)
    const base = model.defaults[key]
    p[key] = base === undefined ? fitted : fitted + input.p[key]! - base
  }
  if (style === 'finger' && p.loopLoss !== undefined) {
    p.loopLoss = Math.max(
      0.02,
      Math.min(0.48, p.loopLoss + input.p.damping! - model.defaults.damping!),
    )
  }
  p.brightness = Math.max(0, Math.min(1, p.brightness!))
  p.decay = Math.max(0.2, p.decay!)
  p.cutoff = Math.max(100, p.cutoff!)
  if (p.drive !== undefined) p.drive = Math.max(1, p.drive)
  const eq = upper.eq.map((gain, i) => mix(lower.eq[i]!, gain))
  let harmonics = upper.harmonics.map((gain, i) => mix(lower.harmonics[i]!, gain))
  // Change the calibrated modal response without exposing boosted cancellation notches.
  for (const key of ['pluckPosition', 'pickupPosition'] as const) {
    const base = model.defaults[key]!
    const value = input.p[key]!
    p[key] = p[key]! - (value - base)
    if (value === base) continue
    const mode = (k: number, position: number) =>
      Math.max(0.05, Math.abs(Math.sin(Math.PI * k * position) / Math.sin(Math.PI * position)))
    harmonics = Array.from(
      { length: 48 },
      (_, i) =>
        (harmonics[i] ?? 0) +
        20 * Math.log10(Math.max(0.5, Math.min(2, mode(i + 1, value) / mode(i + 1, base)))),
    )
  }
  const envelope = upper.envelope?.map((gain, i) => mix(lower.envelope![i]!, gain)) ?? []
  return renderElectric(
    { ...input, hold: Math.min(input.hold, input.p.decay!), p },
    style,
    eq,
    harmonics,
    envelope,
  )
}

export const GUITARS = {
  nylonGuitar: {
    group: 'plucked',
    author: 'Claude Opus 5.5 medium',
    source: 'University of Iowa MIS, Guitar (Raimundo 118 classical guitar, nylon strings)',
    data: ['body-guitar.json'],
    range: [40, 88],
    params: ACOUSTIC_PARAMS,
    seconds: acousticSeconds,
    render: (input) => acoustic(input, { decay: 1, tilt: 0, treble: 1 }),
  },
  steelGuitar: {
    group: 'plucked',
    author: 'Claude Opus 5.5 medium',
    source:
      'University of Iowa MIS, Guitar (Raimundo 118 classical guitar), with steel strings: brighter and longer',
    data: ['body-guitar.json'],
    range: [40, 88],
    params: ACOUSTIC_PARAMS,
    seconds: acousticSeconds,
    // steel strings ring longer and keep their upper partials; a pick adds treble
    render: (input) => acoustic(input, { decay: 1.5, tilt: 3, treble: 0.6 }),
  },
  cleanGuitar: {
    group: 'plucked',
    author: 'GPT 6 Astra high',
    source: 'FreePats CC0, FSBS Fender electric guitar, clean bridge pickup',
    data: ['electric-cleanGuitar.json'],
    range: [40, 88],
    params: {
      brightness: { default: 0.6, min: 0, max: 1, step: 0.01, unit: '' },
      decay: { default: 5, min: 1, max: 8, step: 0.1, unit: 's' },
      release: { default: 0.12, min: 0.02, max: 0.5, step: 0.01, unit: 's' },
      pluckPosition: { default: 0.17, min: 0.06, max: 0.45, step: 0.01, unit: '' },
      pickupPosition: { default: 0.21, min: 0.06, max: 0.45, step: 0.01, unit: '' },
      cutoff: { default: 3800, min: 2500, max: 5500, step: 50, unit: 'Hz' },
      resonance: { default: 0.8, min: 0.5, max: 1.4, step: 0.05, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render: (input) => electric(input, 'clean', 'cleanGuitar'),
  },
  distortionGuitar: {
    group: 'plucked',
    author: 'GPT 6 Astra high',
    source: 'FreePats CC0, FSBS Fender electric guitar, distorted bridge pickup',
    data: ['electric-distortionGuitar.json'],
    range: [40, 88],
    params: {
      brightness: { default: 0.75, min: 0, max: 1, step: 0.01, unit: '' },
      decay: { default: 5, min: 1, max: 8, step: 0.1, unit: 's' },
      release: { default: 0.15, min: 0.02, max: 0.5, step: 0.01, unit: 's' },
      pluckPosition: { default: 0.17, min: 0.06, max: 0.45, step: 0.01, unit: '' },
      pickupPosition: { default: 0.21, min: 0.06, max: 0.45, step: 0.01, unit: '' },
      cutoff: { default: 4500, min: 3000, max: 6000, step: 50, unit: 'Hz' },
      drive: { default: 5, min: 1, max: 12, step: 0.1, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render: (input) => electric(input, 'distorted', 'distortionGuitar'),
  },
  fingerBass: {
    group: 'plucked',
    author: 'GPT 6 Astra high',
    source: 'Karoryfer Samples CC0, Black And Blue Basses, Darkblack finger plucks',
    data: ['electric-fingerBass.json'],
    range: [28, 60],
    params: {
      brightness: { default: 0.3, min: 0, max: 1, step: 0.01, unit: '' },
      decay: { default: 5.5, min: 1, max: 8, step: 0.1, unit: 's' },
      release: { default: 0.12, min: 0.02, max: 0.5, step: 0.01, unit: 's' },
      pluckPosition: { default: 0.3, min: 0.1, max: 0.45, step: 0.01, unit: '' },
      pickupPosition: { default: 0.25, min: 0.08, max: 0.45, step: 0.01, unit: '' },
      cutoff: { default: 1800, min: 600, max: 3500, step: 50, unit: 'Hz' },
      damping: { default: 0.4, min: 0.02, max: 0.48, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render: (input) => electric(input, 'finger', 'fingerBass'),
  },
  slapBass: {
    group: 'plucked',
    author: 'GPT 6 Astra high',
    source: 'published acoustics: Issanchou, Le Carrou, Touzé, Fabre and Doaré (2018)',
    data: ['electric-slapBass.json'],
    range: [28, 64],
    params: {
      brightness: { default: 0.9, min: 0, max: 1, step: 0.01, unit: '' },
      decay: { default: 3.5, min: 0.8, max: 7, step: 0.1, unit: 's' },
      release: { default: 0.1, min: 0.02, max: 0.5, step: 0.01, unit: 's' },
      pluckPosition: { default: 0.12, min: 0.06, max: 0.4, step: 0.01, unit: '' },
      pickupPosition: { default: 0.18, min: 0.06, max: 0.4, step: 0.01, unit: '' },
      cutoff: { default: 6000, min: 2500, max: 8000, step: 50, unit: 'Hz' },
      buzz: { default: 0.16, min: 0, max: 0.4, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render: (input) => electric(input, 'slap', 'slapBass'),
  },
} satisfies Record<string, Voice>
