// SPDX-License-Identifier: Apache-2.0
/** Oud, kora and charango (docs/spec/music-world.md). */
import { dataOf } from '../data'
import { excitation, pluck, stringLoop, type PluckedModel } from './commuted'
import { biquad, fadeIn, highpass1, release, type Voice, type VoiceInput } from './voice'

// Weak keys release a decoded model when its loaded bytes are replaced.
const decoded = new WeakMap<Uint8Array, PluckedModel>()
function body(name: string): PluckedModel {
  const bytes = dataOf(`body-world-${name}.json`)
  let model = decoded.get(bytes)
  if (!model) {
    model = JSON.parse(new TextDecoder().decode(bytes)) as PluckedModel
    decoded.set(bytes, model)
  }
  return model
}

type Instrument = 'oud' | 'kora' | 'charango'
// Oud body regions: E. Degirmenli, idil 104 (2023), 525-534,
// https://doi.org/10.7816/idil-12-104-08 (120 Hz, 180-220 Hz and 700 Hz).
// Above the three measured low notes, retain these warm radiation regions; the
// widths and gains used in extrapolation remain assumptions, not measurements.
// Kora: a skin soundtable over a calabash, documented by Grinnell's collection:
// https://omeka-s.grinnell.edu/s/MusicalInstruments/item/632 . The body and loss are
// fitted to the CC0 performance's cleanest plucks. Nonlinearity is informed by
// J. Woodhouse, "The acoustics of a plucked harp string", JSV 523 (2022), 116669,
// https://doi.org/10.1016/j.jsv.2021.116669 . The rectifying rattle is a heuristic,
// not that paper's full geometric model or a measured kora response.
const CALIBRATION = {
  oud: { brightness: 0.45, decay: 3.5, tone: 125, body: 0.5 },
  kora: { brightness: 0.78, decay: 3.2, tone: 350, body: 0.35 },
  charango: { brightness: 0.94, decay: 2.4, tone: 900, body: 0.25 },
}

/** Time anchors of the measured correction to the string's two-stage pluck decay. */
export const WORLD_ENVELOPE_TIMES = [0, 0.005, 0.015, 0.035, 0.07, 0.14, 0.28, 0.56, 1.12, 2.24]

export interface MeasuredWorldModel extends PluckedModel {
  /** Per register, dB correction at WORLD_ENVELOPE_TIMES; no waveform or phase. */
  envelope: number[][]
  reference: { licence: string; pitches: number[]; urls: string[] }
}

// Repeated notes reuse the same body response. Only the most recent response per
// model is retained; replacement releases the old samples, and weak keys release
// the entry itself when the loaded model changes.
const responses = new WeakMap<PluckedModel, { key: string; samples: Float64Array }>()

function normalize(out: Float64Array, level = 0.75) {
  let peak = 0
  for (let i = 0; i < out.length; i++) peak = Math.max(peak, Math.abs(out[i]!))
  const gain = peak > 0 ? level / peak : 0
  for (let i = 0; i < out.length; i++) out[i] = out[i]! * gain
}

/** Instrument-specific excitation and loop loss, with two separately tuned courses. */
function note(v: VoiceInput, name: Instrument) {
  const { p, sr } = v
  const calibrated = CALIBRATION[name]
  const model = body(name)
  const hold = Math.min(v.hold, p.decay!)
  const timbre = Math.min(1, Math.max(0.3, v.vel + 0.7 * (p.brightness! - calibrated.brightness)))
  const tilt = 12 * (p.brightness! - calibrated.brightness) + 2 * (v.vel - 0.6)
  const key = `${v.midi}:${timbre}:${sr}:${tilt}`
  let response = responses.get(model)
  if (response?.key !== key) {
    response = {
      key,
      samples: excitation(model, v.midi, timbre, sr, Math.round(0.09 * sr), tilt),
    }
    responses.set(model, response)
  }
  const index = model.anchors.findIndex((midi) => midi >= v.midi)
  const hi = index < 0 ? model.loop.length - 1 : index
  const lo = Math.max(0, hi - 1)
  const left = model.loop[lo]!
  const right = model.loop[hi]!
  const fraction =
    lo === hi ? 0 : Math.min(1, Math.max(0, (v.midi - left[0]!) / (right[0]! - left[0]!)))
  const at = (column: number) => left[column]! + (right[column]! - left[column]!) * fraction
  const t60 = (at(1) * p.decay!) / calibrated.decay
  const a = at(2)
  const b = at(3)
  const ratio = name === 'kora' ? 1 : 2 ** (p.detune! / 2400)
  const out = new Float64Array(v.n)
  const string = (frequency: number, delay: number) => {
    const offset = Math.round(delay * sr)
    pluck(
      out.subarray(offset),
      stringLoop(frequency, sr, t60, a, b),
      response.samples,
      Math.max(0, Math.round(hold * sr) - offset),
      stringLoop(frequency, sr, 0.12, a, b).g,
    )
  }
  string(v.f / ratio, 0)
  if (name !== 'kora') {
    string(v.f * ratio, name === 'charango' ? p.stroke! : 0)
  }
  if (name === 'kora' && p.buzz! > 0) {
    normalize(out)
    // A loose bridge rattle follows the string's motion. Its amplitude dies with the
    // string rather than sustaining an independent noise oscillator.
    const rattle = out.map((sample) => sample * Math.abs(sample))
    biquad(rattle, 'highpass', 1800, Math.SQRT1_2, sr)
    for (let i = 0; i < out.length; i++) out[i] = out[i]! + 8 * p.buzz! * rattle[i]!
  }
  if (name !== 'charango') {
    const envelope = (model as MeasuredWorldModel).envelope
    const gainAt = (frame: number) =>
      envelope[lo]![frame]! + (envelope[hi]![frame]! - envelope[lo]![frame]!) * fraction
    // The coarse envelope follows measured attack and double decay. Beyond the last
    // measured point the fitted string loop continues to ring, rather than looping audio.
    for (let frame = 0; frame < WORLD_ENVELOPE_TIMES.length; frame++) {
      const from = Math.round(WORLD_ENVELOPE_TIMES[frame]! * sr)
      const next = WORLD_ENVELOPE_TIMES[frame + 1]
      const to = next === undefined ? out.length : Math.round(next * sr)
      let gain = 10 ** (gainAt(frame) / 20)
      const step =
        next === undefined ? 1 : 10 ** ((gainAt(frame + 1) - gainAt(frame)) / (20 * (to - from)))
      for (let i = from; i < Math.min(to, out.length); i++) {
        out[i] = out[i]! * gain
        gain *= step
      }
    }
  }
  // Defaults reproduce the fitted body. The existing controls change its broad
  // resonance relative to that reference; they do not add a second default body.
  if (p.tone !== calibrated.tone || p.body !== calibrated.body) {
    biquad(out, 'peak', calibrated.tone, 1.2, sr, -12 * calibrated.body)
    biquad(out, 'peak', p.tone!, 1.2, sr, 12 * p.body!)
  }
  highpass1(out, 20, sr)
  fadeIn(out, sr, name === 'kora' ? 0.002 : 0.0005)
  normalize(out, name === 'kora' ? 0.9 : 0.75)
  release(out, sr, hold, p.release!)
  return out
}

export const WORLD = {
  oud: {
    group: 'plucked',
    author: 'GPT 6.1 Sol xhigh',
    source: 'Freesound CC0, hammondman: real oud G2, A2 and C3 (HQ MP3 previews)',
    data: ['body-world-oud.json'],
    range: [40, 76],
    params: {
      brightness: { default: 0.45, min: 0.1, max: 0.9, step: 0.01, unit: '' },
      decay: { default: 3.5, min: 0.4, max: 5, step: 0.1, unit: 's' },
      release: { default: 0.12, min: 0.02, max: 0.6, step: 0.01, unit: 's' },
      detune: { default: 1, min: 0, max: 16, step: 0.5, unit: 'cents' },
      tone: { default: 125, min: 100, max: 250, step: 1, unit: 'Hz' },
      body: { default: 0.5, min: 0, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render: (v) => note(v, 'oud'),
  },
  kora: {
    group: 'plucked',
    author: 'GPT 6.1 Sol xhigh',
    source: 'Freesound CC0, nome_diva: Kora.wav with Ronan Mallejac (HQ MP3 preview)',
    data: ['body-world-kora.json'],
    range: [41, 77],
    params: {
      brightness: { default: 0.78, min: 0.1, max: 0.98, step: 0.01, unit: '' },
      decay: { default: 3.2, min: 0.5, max: 7, step: 0.1, unit: 's' },
      release: { default: 0.18, min: 0.02, max: 0.8, step: 0.01, unit: 's' },
      buzz: { default: 0.06, min: 0, max: 0.5, step: 0.01, unit: '' },
      tone: { default: 350, min: 180, max: 650, step: 1, unit: 'Hz' },
      body: { default: 0.35, min: 0, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render: (v) => note(v, 'kora'),
  },
  charango: {
    group: 'plucked',
    author: 'GPT 6 Astra high',
    source: 'Freesound CC0, Bmangelo: Charango_improv.wav (HQ MP3 preview, short monophonic cuts)',
    data: ['body-world-charango.json'],
    range: [64, 88],
    params: {
      brightness: { default: 0.94, min: 0.3, max: 0.99, step: 0.01, unit: '' },
      decay: { default: 2.4, min: 0.4, max: 5, step: 0.1, unit: 's' },
      release: { default: 0.1, min: 0.02, max: 0.6, step: 0.01, unit: 's' },
      detune: { default: 1, min: 0, max: 16, step: 0.5, unit: 'cents' },
      stroke: { default: 0, min: 0, max: 0.02, step: 0.001, unit: 's' },
      tone: { default: 900, min: 500, max: 1600, step: 10, unit: 'Hz' },
      body: { default: 0.25, min: 0, max: 1, step: 0.01, unit: '' },
    },
    seconds: (p, hold) => Math.min(hold, p.decay!) + p.release!,
    render: (v) => note(v, 'charango'),
  },
} satisfies Record<string, Voice>
