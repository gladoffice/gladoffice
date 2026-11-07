// SPDX-License-Identifier: Apache-2.0
/**
 * How close a render is to a real recording (docs/spec/music.md, Realism): the distance
 * over time between their log-mel spectra (dB) and between their MFCCs, after both are
 * highpassed at 25 Hz and scaled to the same RMS (timbre and its evolution count,
 * loudness does not), averaged over frames weighted by the reference's loudness above
 * its noise floor, both spectra floored per band at the reference's hiss + 3 dB or 60 dB
 * below its peak.
 * Lower is closer; equal signals score 0.
 *
 *   bun tools/analyze/score.ts <preset> <instrument> [--params '{"brightness":0.5}']
 *     [--seconds 3] [--label before] [--notes 60,64]
 *
 * renders every note of the corpus instrument with the preset at the note's pitch and
 * dynamic, prints the per-note and mean scores and appends them to
 * `<SCORES>/<preset>--<instrument>.json` with the label.
 */
import { appendFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { defaultParams, type InstrumentPreset } from '../../src'
import { renderVoice } from '../../src/synth/instruments'
import { biquad } from '../../src/synth/instruments/voice'
import { mulberry32 } from '../../src/synth/prng'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { SR, VELOCITY, corpusAudio, corpusIndex, soundingSeconds, SAMPLES } from './audio'

export { soundingSeconds }
import { melFilters, stft } from './dsp'

export const SCORES = join(SAMPLES, 'scores')

const SIZE = 2048
const HOP = 512
const BANDS = 40
const COEFFICIENTS = 13
/** spectra this far below the reference's loudest frame count as this floor */
const FLOOR_DB = 60

const filters = melFilters(BANDS, SIZE, SR)

/** Log-mel spectra (dB) of `x`, `frames` frames long. */
function melDb(x: Float64Array, frames: number): Float64Array[] {
  return stft(x, SIZE, HOP, frames).map((power) =>
    Float64Array.from(filters, (f) => {
      let e = 0
      for (let k = 0; k < power.length; k++) e += f[k]! * power[k]!
      return 10 * Math.log10(e + 1e-20)
    }),
  )
}

/** DCT-II coefficients 1..COEFFICIENTS-1 of a log-mel frame (c0, the level, left out). */
function mfcc(frame: Float64Array): Float64Array {
  const out = new Float64Array(COEFFICIENTS - 1)
  for (let c = 1; c < COEFFICIENTS; c++) {
    let s = 0
    for (let b = 0; b < BANDS; b++) s += frame[b]! * Math.cos((Math.PI * c * (b + 0.5)) / BANDS)
    out[c - 1] = s * Math.sqrt(2 / BANDS)
  }
  return out
}

const rmsOf = (x: Float64Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length) || 1

export interface Distance {
  /** mean RMS difference of the log-mel spectra per frame, dB */
  envelope: number
  /** mean Euclidean distance of MFCC 1-12 per frame (dB-scaled cepstrum) */
  mfcc: number
}

/** Distance of `render` from `reference` over their first `seconds`, both from onset. */
export function distance(render: Float64Array, reference: Float64Array, seconds = 3): Distance {
  const n = Math.min(Math.round(seconds * SR), reference.length)
  // 4th-order highpass at 25 Hz: subsonic drift in a recording must not set its level
  const a = render.slice(0, n)
  const b = reference.slice(0, n)
  for (const x of [a, b])
    for (let pass = 0; pass < 2; pass++) biquad(x, 'highpass', 25, Math.SQRT1_2, SR)
  const ga = 1 / rmsOf(a)
  const gb = 1 / rmsOf(b)
  const frames = Math.max(1, Math.floor(n / HOP))
  const ma = melDb(
    Float64Array.from(a, (v) => v * ga),
    frames,
  )
  const mb = melDb(
    Float64Array.from(b, (v) => v * gb),
    frames,
  )
  let top = -Infinity
  for (const f of mb) for (const v of f) top = Math.max(top, v)
  // per band, the reference's hiss (its 10th-percentile level) + 3 dB, or 60 dB below its
  // peak if that is higher: a clean render is not penalised for the recording's noise
  const floors = Float64Array.from({ length: BANDS }, (_, k) => {
    const levels = mb.map((f) => f[k]!).sort((x, y) => x - y)
    return Math.max(top - FLOOR_DB, levels[Math.floor(levels.length * 0.1)]! + 3)
  })
  // frames weigh by the reference's loudness above the floor, so the attack and the
  // body of the note count more than a quiet tail
  let envelope = 0
  let cepstral = 0
  let total = 0
  for (let t = 0; t < frames; t++) {
    const fa = ma[t]!.map((v, k) => Math.max(v, floors[k]!))
    const fb = mb[t]!.map((v, k) => Math.max(v, floors[k]!))
    const weight = Math.max(...mb[t]!.map((v, k) => v - floors[k]!))
    if (weight <= 0) continue
    let s = 0
    for (let k = 0; k < BANDS; k++) s += (fa[k]! - fb[k]!) ** 2
    envelope += weight * Math.sqrt(s / BANDS)
    const ca = mfcc(fa)
    const cb = mfcc(fb)
    let c = 0
    for (let k = 0; k < ca.length; k++) c += (ca[k]! - cb[k]!) ** 2
    cepstral += weight * Math.sqrt(c)
    total += weight
  }
  return { envelope: envelope / (total || 1), mfcc: cepstral / (total || 1) }
}

/** the spectral models load on the first render, so tools that only cut audio never need them */
let modelsLoaded = false

/** One note of a preset with its defaults and `params`, as the synth renders it. */
export function renderNote(
  preset: string,
  midi: number,
  vel: number,
  hold: number,
  params: Record<string, number> = {},
): Float64Array {
  if (!modelsLoaded) {
    loadDataFromDisk()
    modelsLoaded = true
  }
  const p = { ...defaultParams(preset as InstrumentPreset), ...params }
  return renderVoice(preset as InstrumentPreset, p, [midi], hold, vel, SR, mulberry32(1))
}

function main(argv: string[]) {
  const [preset, instrument] = argv
  if (!preset || !instrument) throw new Error('usage: score.ts <preset> <instrument> [options]')
  const option = (name: string) => {
    const i = argv.indexOf(`--${name}`)
    return i < 0 ? undefined : argv[i + 1]
  }
  const params = JSON.parse(option('params') ?? '{}')
  const seconds = Number(option('seconds') ?? 3)
  const only = option('notes')?.split(',').map(Number)
  const rows: { midi: number; dynamic: string; envelope: number; mfcc: number }[] = []
  for (const note of corpusIndex(instrument)) {
    if (only && !only.includes(note.midi)) continue
    const reference = corpusAudio(instrument, note)
    const hold = Math.max(0.1, soundingSeconds(reference) - 0.1)
    const render = renderNote(preset, note.midi, VELOCITY[note.dynamic], hold, params)
    const d = distance(render, reference, seconds)
    rows.push({ midi: note.midi, dynamic: note.dynamic, ...d })
    console.log(
      `${note.dynamic} ${note.midi}: envelope ${d.envelope.toFixed(1)} dB, mfcc ${d.mfcc.toFixed(1)}`,
    )
  }
  const mean = (k: 'envelope' | 'mfcc') => rows.reduce((s, r) => s + r[k], 0) / (rows.length || 1)
  const summary = { envelope: mean('envelope'), mfcc: mean('mfcc') }
  console.log(
    `${preset} vs ${instrument}: envelope ${summary.envelope.toFixed(2)} dB, mfcc ${summary.mfcc.toFixed(2)} (${rows.length} notes)`,
  )
  mkdirSync(SCORES, { recursive: true })
  appendFileSync(
    join(SCORES, `${preset}--${instrument}.json`),
    JSON.stringify({ label: option('label') ?? '', params, seconds, summary, rows }) + '\n',
  )
}

if (process.argv[1]?.endsWith('score.ts')) main(process.argv.slice(2))
