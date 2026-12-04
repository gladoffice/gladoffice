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
import { renderVoice } from '../../src/synth/voice-render'
import { mulberry32 } from '../../src/synth/prng'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { SR, VELOCITY, corpusAudio, corpusIndex, soundingSeconds, SAMPLES } from './audio'

export { soundingSeconds }
import { melFilters, stft } from './dsp'
import { measureDistance, type Distance } from './spectral-distance'

export type { Distance }

export const SCORES = join(SAMPLES, 'scores')

const SIZE = 2048
const HOP = 512
const BANDS = 40
const COEFFICIENTS = 13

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

/** Distance of `render` from `reference` over their first `seconds`, both from onset. */
export function distance(render: Float64Array, reference: Float64Array, seconds = 3): Distance {
  return measureDistance(render, reference, seconds, melDb, mfcc)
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
