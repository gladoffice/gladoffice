// SPDX-License-Identifier: Apache-2.0
/** Folk strings: commuted waveguides (docs/spec/music-folk.md). No recorded audio ships. */
import type { ParamSpec } from '../../model'
import { dataOf } from '../data'
import { excitation, pluck, stringLoop, type PluckedModel } from './commuted'
import { fadeIn, highpass1, release, type Params, type Voice, type VoiceInput } from './voice'

const decoded = new WeakMap<Uint8Array, PluckedModel>()
// Keep only the last excitation per model; a new pitch or timbre releases the old one.
const excitations = new WeakMap<PluckedModel, { key: string; samples: Float64Array }>()

/** Cache by the loaded bytes, so replacing data also replaces the decoded model. */
function body(name: string): PluckedModel {
  const bytes = dataOf(`body-${name}.json`)
  let model = decoded.get(bytes)
  if (!model) {
    model = JSON.parse(new TextDecoder().decode(bytes)) as PluckedModel
    decoded.set(bytes, model)
  }
  return model
}

const PARAMS: Record<string, ParamSpec> = {
  brightness: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
  decay: { default: 1, min: 0.3, max: 2.5, step: 0.05, unit: '' },
  release: { default: 0.15, min: 0.02, max: 1, step: 0.01, unit: 's' },
  pluckPosition: { default: 0, min: 0, max: 0.45, step: 0.01, unit: '' },
  level: { default: 0.75, min: 0.1, max: 0.9, step: 0.01, unit: '' },
}

export interface MandolinModel extends PluckedModel {
  /** Length of the reconstructed pick/body response, in seconds. */
  pickSeconds: number
  /** Complementary body-band edges (Hz), envelope times (s), then [pitch][band][time] dB. */
  cutoffs: number[]
  times: number[]
  envelopes: number[][][]
}

/** Fit body-band decay independently of the string loop's monotonic treble loss. */
function mandolinBody(out: Float64Array, v: VoiceInput, model: MandolinModel, transpose: number) {
  const upper = model.anchors.findIndex((midi) => midi >= v.midi)
  const hi = upper < 0 ? model.anchors.length - 1 : upper
  const lo = Math.max(0, hi - 1)
  const blend =
    hi === lo
      ? 0
      : Math.max(
          0,
          Math.min(1, (v.midi - model.anchors[lo]!) / (model.anchors[hi]! - model.anchors[lo]!)),
        )
  const states = new Float64Array(model.cutoffs.length)
  const last = model.cutoffs.length
  const coefficients = model.cutoffs.map(
    (hz) => 1 - Math.exp((-2 * Math.PI * hz * transpose) / v.sr),
  )
  const gains = model.envelopes[lo]!.map((band, b) =>
    band.map((db, t) => db + blend * (model.envelopes[hi]![b]![t]! - db)),
  )
  let frame = 0
  let peak = 0
  const times = model.times.map((t) => Math.round(t * v.p.decay! * v.sr))
  for (let i = 0; i < out.length;) {
    const end = times[frame + 1] ?? out.length
    const stop = Math.min(out.length, end)
    const level = gains.map((band) => 10 ** (band[frame]! / 20))
    const step = gains.map((band) =>
      frame + 1 < model.times.length
        ? 10 ** ((band[frame + 1]! - band[frame]!) / (20 * (end - i)))
        : 1,
    )
    for (; i < stop; i++) {
      let rest = out[i]!
      let y = 0
      for (let b = 0; b < coefficients.length; b++) {
        states[b] = states[b]! + coefficients[b]! * (rest - states[b]!)
        y += states[b]! * level[b]!
        rest -= states[b]!
        level[b] = level[b]! * step[b]!
      }
      y += rest * level[last]!
      level[last] = level[last]! * step[last]!
      out[i] = y
      peak = Math.max(peak, Math.abs(y))
    }
    frame++
  }
  const gain = peak > 0 ? v.p.level! / peak : 0
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * gain
}

function string(
  v: VoiceInput,
  model: PluckedModel,
  frequencies = [v.f],
  bodySeconds = 0.09,
  transpose = 1,
) {
  const { p, midi, vel, f, sr, n, hold } = v
  const upper = model.loop.findIndex((row) => row[0]! >= midi)
  const hi = upper < 0 ? model.loop.length - 1 : upper
  const lo = Math.max(0, hi - 1)
  const aRow = model.loop[lo]!
  const bRow = model.loop[hi]!
  const mix = hi === lo ? 0 : Math.min(1, (midi - aRow[0]!) / (bRow[0]! - aRow[0]!))
  const at = (i: number) => aRow[i]! + mix * (bRow[i]! - aRow[i]!)
  const t60 = at(1) * p.decay!
  const a = at(2)
  const b = at(3)
  const key = `${midi}/${vel}/${sr}/${p.brightness}/${bodySeconds}/${transpose}`
  let cached = excitations.get(model)
  if (cached?.key !== key) {
    cached = {
      key,
      samples: excitation(
        model,
        midi,
        Math.min(1, Math.max(0.3, vel + 0.35 * (2 * p.brightness! - 1))),
        sr / transpose,
        Math.round((bodySeconds * sr) / transpose),
        // One-dynamic corpora still need an audible brightness control.
        12 * (p.brightness! - 0.5),
      ),
    }
    excitations.set(model, cached)
  }
  const samples = cached.samples
  let ex = samples
  if (p.pluckPosition! > 0) {
    const delay = (p.pluckPosition! * sr) / f
    const whole = Math.floor(delay)
    const fraction = delay - whole
    ex = Float64Array.from({ length: ex.length + whole + 1 }, (_, i) => {
      const j = i - whole
      return (
        (samples[i] ?? 0) - (samples[j] ?? 0) * (1 - fraction) - (samples[j - 1] ?? 0) * fraction
      )
    })
  }
  const out = new Float64Array(n)
  for (const [i, hz] of frequencies.entries())
    pluck(
      out,
      stringLoop(hz, sr, t60, a, b),
      // Unequal pick contact keeps a paired course from cancelling to silence.
      i === 0 ? ex : ex.map((sample) => sample * 0.8),
      Math.round(hold * sr),
      stringLoop(hz, sr, 0.12, a, b).g,
    )
  highpass1(out, 20, sr)
  fadeIn(out, sr, 0.0005)
  let peak = 0
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(out[i]!))
  const gain = peak > 0 ? p.level! / peak : 0
  for (let i = 0; i < n; i++) out[i] = out[i]! * gain
  release(out, sr, hold, p.release!)
  return out
}

/** `[midi, dB]`: how far a harp note's peak lies over the RMS of its first 0.2 s, by register. */
const HARP_CREST = [
  [24, 17],
  [34, 14],
  [40, 13.5],
  [52, 12],
  [58, 8.5],
  [74, 8.5],
  [92, 18],
  [103, 20],
]

/**
 * The excitation is one pulse whose height varies from string to string and with the velocity, and
 * the peak is the pulse: levelled on it, neighbouring notes and loud ones come out uneven. The
 * harp is levelled on its first 0.2 s, and what the pulse then has over `level` is rounded off.
 */
function harp(v: VoiceInput) {
  const out = string(v, body('harp'))
  // a pitch outside the range is levelled as the last one in it
  const at = Math.max(24, Math.min(103, v.midi))
  const upper = Math.max(
    1,
    HARP_CREST.findIndex(([midi]) => midi! >= at),
  )
  const [a, b] = [HARP_CREST[upper - 1]!, HARP_CREST[upper]!]
  const crest = a[1]! + ((b[1]! - a[1]!) * (at - a[0]!)) / (b[0]! - a[0]!)
  const n = Math.round(0.2 * v.sr)
  // a shorter note is a held one that ends early: it takes the held one's gain
  const short = v.hold < 0.2
  const long = short ? string({ ...v, hold: 0.2, n }, body('harp')) : out
  const top = v.p.level!
  const knee = 0.7 * top
  const round = (y: number) => {
    const over = Math.abs(y) - knee
    return over > 0 ? Math.sign(y) * (knee + (top - knee) * Math.tanh(over / (top - knee))) : y
  }
  let gain = 1
  // rounding takes some of the level away again, so the gain settles over a few passes
  for (let pass = 0; pass < 3; pass++) {
    let power = 0
    for (const y of long.subarray(0, n)) power += round(y * gain) ** 2
    if (!power) return out
    gain *= (top * 10 ** (-crest / 20)) / Math.sqrt(power / n)
  }
  if (short) {
    // both are scaled to their own peak, which a short note may end before
    const energy = (x: Float64Array) =>
      x.subarray(0, Math.ceil(Math.max(0.001, v.hold) * v.sr)).reduce((sum, y) => sum + y * y, 0)
    gain *= Math.sqrt(energy(long) / (energy(out) || 1))
  }
  return out.map((y) => round(y * gain))
}

/** Two strings per course; a new pick damps the preceding stroke. */
function mandolin(v: VoiceInput) {
  const { f, sr, n, p, hold } = v
  const model = body('mandolin') as MandolinModel
  const tremolo = p.tremolo!
  const step = Math.round(sr / p.tremoloRate!)
  const strokeHold = tremolo > 0 ? (0.75 * step) / sr : Math.min(hold, 3 * p.decay!)
  const length = tremolo > 0 ? Math.min(n, step + Math.ceil(p.release! * sr)) : n
  const spread = 2 ** (p.detune! / 2400)
  // Outside the recorded octave, transpose its nearest measured excitation instead
  // of exciting a high string with the low register's long, fixed-frequency ringing.
  const measuredMidi = Math.max(model.anchors[0]!, Math.min(model.anchors.at(-1)!, v.midi))
  const transpose = 2 ** ((v.midi - measuredMidi) / 12)
  const pickSeconds =
    tremolo > 0 ? Math.min(model.pickSeconds, (0.25 * step) / sr) : model.pickSeconds
  // Stretch treble decay with the fundamental when the player changes decay.
  const strings =
    p.decay === 1
      ? model
      : {
          ...model,
          loop: model.loop.map(([midi, t60, a, b]) => [
            midi!,
            t60!,
            a!,
            -a! + (a! + b!) / p.decay!,
          ]),
        }
  const stroke = string(
    { ...v, n: length, hold: strokeHold },
    strings,
    [f / spread, f * spread],
    pickSeconds,
    transpose,
  )
  mandolinBody(stroke, v, model, transpose)
  release(stroke, sr, strokeHold, p.release!)
  if (tremolo === 0) return stroke
  const out = new Float64Array(n)
  for (let start = 0; start < n; start += step) {
    if (start > 0 && start >= hold * sr) break
    const gain = start === 0 ? 1 : tremolo
    for (let i = 0; i < length && start + i < n; i++) {
      out[start + i] = out[start + i]! + gain * stroke[i]!
    }
  }
  release(out, sr, hold, p.release!)
  return out
}

const seconds = (p: Params, hold: number) => hold + p.release!

export const FOLK = {
  harp: {
    group: 'plucked',
    author: 'GPT 6 Astra xhigh',
    source: 'FreePats Concert Harp, K. Smith / Versilian Studios (CC0)',
    data: ['body-harp.json'],
    range: [24, 103],
    params: PARAMS,
    seconds,
    render: harp,
  },
  banjo: {
    group: 'plucked',
    author: 'GPT 6 Astra xhigh',
    source: 'itsclipping, SX six-string banjo / ganjo (CC0)',
    data: ['body-banjo.json'],
    range: [48, 84],
    params: PARAMS,
    seconds,
    // Inverse-filtered excitation includes the drum head and bridge response.
    render: (v) => string(v, body('banjo')),
  },
  mandolin: {
    group: 'plucked',
    author: 'GPT 6.1 Sol xhigh',
    source: 'Taku19810729, mandolin-CDEFGABC.wav, Freesound 255837 (CC0)',
    data: ['body-mandolin.json'],
    range: [55, 91],
    params: {
      ...PARAMS,
      release: { default: 0.06, min: 0.01, max: 0.2, step: 0.01, unit: 's' },
      detune: { default: 4, min: 0, max: 16, step: 0.1, unit: 'cents' },
      tremolo: { default: 0, min: 0, max: 1, step: 0.01, unit: '' },
      tremoloRate: { default: 12, min: 4, max: 20, step: 0.1, unit: 'Hz' },
    },
    seconds: (p, hold) => (p.tremolo! > 0 ? hold : Math.min(hold, 3 * p.decay!)) + p.release!,
    // Commuted pick/body spectrum and passive loop losses fitted to the approved
    // CC0 C4–C5 scale; paired courses and tremolo remain procedural.
    render: mandolin,
  },
  ukulele: {
    group: 'plucked',
    author: 'GPT 6 Astra xhigh',
    source: 'FreePats Flight Fireball tenor ukulele, Mateusz Dąbrowski (CC0)',
    data: ['body-ukulele.json'],
    range: [60, 81],
    params: PARAMS,
    seconds,
    render: (v) => string(v, body('ukulele')),
  },
} satisfies Record<string, Voice>
