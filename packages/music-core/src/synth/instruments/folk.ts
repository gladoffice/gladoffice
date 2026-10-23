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

function string(v: VoiceInput, model: PluckedModel, frequencies = [v.f], bodySeconds = 0.09) {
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
  const key = `${midi}/${vel}/${sr}/${p.brightness}`
  let cached = excitations.get(model)
  if (cached?.key !== key) {
    cached = {
      key,
      samples: excitation(
        model,
        midi,
        Math.min(1, Math.max(0.3, vel + 0.35 * (2 * p.brightness! - 1))),
        sr,
        Math.round(bodySeconds * sr),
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

/** Two strings per course; a new pick damps the preceding stroke. */
function mandolin(v: VoiceInput) {
  const { f, sr, n, p, hold } = v
  const model = body('mandolin')
  const tremolo = p.tremolo!
  const step = Math.round(sr / p.tremoloRate!)
  const strokeHold = tremolo > 0 ? step / sr : Math.min(hold, 3 * p.decay!)
  const length = tremolo > 0 ? Math.min(n, step + Math.ceil(p.release! * sr)) : n
  const spread = 2 ** (p.detune! / 2400)
  const stroke = string(
    { ...v, n: length, hold: strokeHold },
    model,
    [f / spread, f * spread],
    0.02,
  )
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
    render: (v) => string(v, body('harp')),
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
    author: 'GPT 6 Astra xhigh',
    source: 'published acoustics: Quintavalla, Gabrielli and Canevari; Cohen and Rossing',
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
    // Air mode near 200 Hz, board mode 450–700 Hz, treble rolloff above 2.5 kHz:
    // https://doi.org/10.1163/27723194-bja10001; https://doi.org/10.1250/ast.24.1.
    // Body gains, widths and loop losses are design choices, not recording fits.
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
