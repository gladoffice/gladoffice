// SPDX-License-Identifier: Apache-2.0
/** Rebuild the four CC0 world-flute corpora and parameter models; no audio ships.
 * bun tools/analyze/flutes.ts corpus|models [dizi|shakuhachi|quena|ney]
 * Approved item pages and quoted licences: docs/spec/music-flutes.md.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { FLUTES } from '../../src/synth/instruments/flutes'
import { registerData } from '../../src/synth/data'
import { mulberry32 } from '../../src/synth/prng'
import {
  bandCentres,
  decodeModel,
  encodeModel,
  GRID_MS,
  RELEASE_MS,
  SILENT_DB,
  type SpectralModel,
  type SpectralNote,
} from '../../src/synth/spectral/format'
import { analyseNote, attackStart, TARGET_RMS } from './analyze'
import {
  CORPUS,
  SR,
  VELOCITY,
  corpusIndex,
  readAudio,
  soundingSeconds,
  writeWav,
  type CorpusNote,
  SAMPLES,
} from './audio'
import { segments, notePitch } from './split'
import { spectralAudio } from './spectral-audio'
import {
  demodulate,
  integratePhase,
  longSpectrum,
  pitchTrack,
  sampleGrid,
  subtract,
} from './spectral-partials'
import { distance } from './score'
import { noiseBands } from './spectral-noise'

const FREE = join(SAMPLES, 'free')
const NAMES = ['dizi', 'shakuhachi', 'quena', 'ney'] as const
type Name = (typeof NAMES)[number]
const DIZI = [
  [67, '384940'],
  [71, '384944'],
  [74, '384941'],
  [79, '384954'],
  [86, '384961'],
] as const
// Boundaries are inspected on the original phrase's pitch track, never chromatic runs.
// These retain one pitch, including its small expressive deviations, not neighbouring notes.
const NEY = [
  [78, 0.005, 0.43],
  [69, 9.775, 11.78],
  [65, 11.98, 13.95],
  [61, 14.0, 14.95],
  [60, 15.0, 15.72],
  [57, 21.0, 21.48],
  [59, 23.55, 24.15],
] as const

function corpus(name: Name) {
  const dir = join(CORPUS, name)
  mkdirSync(dir, { recursive: true })
  const notes: CorpusNote[] = []
  const add = (midi: number, x: Float64Array, source: string) => {
    const file = `mf-${midi}.wav`
    writeWav(join(dir, file), x)
    notes.push({ midi, dynamic: 'mf', file, source })
  }
  const audio = (file: string) => {
    const x = readAudio(join(FREE, name, file))
    biquad(x, 'highpass', 60, Math.SQRT1_2, SR)
    x.reverse()
    biquad(x, 'highpass', 60, Math.SQRT1_2, SR)
    return x.reverse()
  }
  if (name === 'dizi') {
    for (const [midi, id] of DIZI) {
      const file = `freesound-${id}-hq.mp3`
      add(midi, audio(file), `Hypnotriod, ${file}; natural label, corrected octave; CC0`)
    }
  } else if (name === 'shakuhachi') {
    add(
      69,
      audio('commons-shakuhachi-440Hz.ogg'),
      'Commons Shakuhachi-flute-440Hz.ogg, --DeletedUser--; CC0',
    )
  } else if (name === 'quena') {
    const x = audio('freesound-569392-hq.mp3')
    const found = segments(x)
    for (const [i, span] of found.entries()) {
      const pitch = notePitch(x, span, 67, 91)
      if (pitch.aperiodicity > 0.1) continue
      const midi = Math.round(pitch.midi)
      const end = Math.min(span[1] + Math.round(0.3 * SR), found[i + 1]?.[0] ?? x.length)
      add(
        midi,
        x.subarray(span[0], end),
        `MarleneAyni, freesound-569392-hq.mp3, ${(span[0] / SR).toFixed(3)}–${(end / SR).toFixed(3)} s; CC0`,
      )
    }
  } else {
    const x = audio('freesound-440817-hq.mp3')
    for (const [midi, from, to] of NEY) {
      // Five ms before a legato boundary can contain the previous pitch: leave that out.
      const cut = x.subarray(Math.round(from * SR), Math.round(to * SR))
      const padding = Math.round(0.005 * SR)
      const note = new Float64Array(cut.length + padding)
      note.set(cut, padding)
      add(midi, note, `avnonsen, freesound-440817-hq.mp3, ${from}–${to} s; stable phrase cut, CC0`)
    }
  }
  notes.sort((a, b) => a.midi - b.midi)
  writeFileSync(join(dir, 'index.json'), JSON.stringify(notes, null, 1) + '\n')
  writeFileSync(
    join(dir, 'SOURCE.txt'),
    `Reference recordings and per-item CC0 quotations: ${join(FREE, name, 'SOURCE.txt')}\nCut recipe: packages/music-core/tools/analyze/flutes.ts\nDate: 2026-10-24\nMono 44.1 kHz, 24-bit PCM, zero-phase 60 Hz highpass. One observed dynamic, labelled mf without a calibrated strength claim.\n` +
      notes.map((n) => `${n.file}: ${n.source}`).join('\n') +
      '\n',
  )
  console.log(`${name}: ${notes.length} notes, MIDI ${notes[0]!.midi}–${notes.at(-1)!.midi}`)
}

/** Fit residual strength against the same log-mel objective used by score.ts. */
export function fitBreath(name: Name, model: SpectralModel) {
  // Fit the quantised representation that will actually be rendered from disk.
  model.notes = decodeModel(encodeModel(model)).notes
  const voice = FLUTES[name]
  const params = Object.fromEntries(
    Object.entries(voice.params).map(([key, spec]) => [key, spec.default]),
  )
  for (const corpus of corpusIndex(name)) {
    const reference = spectralAudio(name, corpus)
    const hold = Math.max(0.1, soundingSeconds(reference) - 0.1)
    const note = model.notes.find((note) => note.midi === corpus.midi)!
    const original = note.noise
    let best = Infinity
    let bestGain = 1
    const adjusted = (gain: number) =>
      original.map((env) =>
        env.map((db) => (db <= SILENT_DB ? db : Math.max(SILENT_DB, db + 20 * Math.log10(gain)))),
      )
    for (const gain of [0.125, 0.25, 0.5, 0.75, 1, 1.5, 2]) {
      note.noise = adjusted(gain)
      registerData(`flutes-${name}.bin`, encodeModel(model))
      const rendered = voice
        .render({
          f: mtof(corpus.midi),
          midi: corpus.midi,
          hold,
          vel: VELOCITY[corpus.dynamic],
          p: params,
          sr: SR,
          n: Math.ceil(voice.seconds(params, hold) * SR),
          rng: mulberry32(1),
        })
        .map((sample) => sample * VELOCITY[corpus.dynamic])
      const score = distance(rendered, reference)
      if (score.envelope < best) {
        best = score.envelope
        bestGain = gain
      }
    }
    note.noise = adjusted(bestGain)
    console.log(`${name} ${corpus.midi}: breath ×${bestGain}, ${best.toFixed(2)} dB`)
  }
}

/** Remeasure the very clean A4 tone's air without subtracting its held residual. */
function shakuhachiBreath(x: Float64Array, note: SpectralNote, model: SpectralModel) {
  const start = attackStart(x)
  const half = x.subarray(start, Math.min(x.length, start + SR / 2))
  const gain =
    20 * Math.log10(TARGET_RMS / Math.sqrt(half.reduce((sum, v) => sum + v * v, 0) / half.length))
  const f = mtof(note.midi) * 2 ** (note.tuning / 1200)
  const phase = integratePhase(pitchTrack(x, f, f, SR), SR)
  const residual = x.slice()
  for (const partial of note.partials) {
    const hz = partial.k * f
    subtract(residual, demodulate(x, hz, Math.min(f, 150), SR, phase), hz, SR, phase)
  }
  const padded = new Float64Array(2 * residual.length + 1024)
  padded.set(residual)
  const noise = noiseBands(padded, start, SR, model.bands)
  note.noise = noise.db.map((db) => {
    const env = sampleGrid(db, model.grid, noise.resolution).map((db) => db + gain)
    for (let j = note.sustain + 1; j < env.length; j++) env[j] = SILENT_DB
    return env
  })
}

function model(name: Name) {
  const grid =
    name === 'dizi' || name === 'shakuhachi'
      ? GRID_MS
      : [
          0, 2, 5, 10, 20, 35, 60, 100, 160, 250, 400, 550, 700, 900, 1150, 1400, 1700, 2100, 2500,
          3000, 4000, 5000, 6300, 8000, 10000,
        ]
  const fitted: SpectralModel = {
    kind: 'sustained',
    grid,
    releaseGrid: RELEASE_MS,
    bands: bandCentres(),
    notes: [],
  }
  for (const corpus of corpusIndex(name)) {
    const x = spectralAudio(name, corpus)
    let note: SpectralNote
    if (name === 'dizi' || name === 'shakuhachi') {
      // These stable sustained recordings measure closer with the original peak fit.
      note = analyseNote(x, corpus.midi, VELOCITY[corpus.dynamic], { kind: 'sustained', grid })
      if (name === 'shakuhachi') {
        // Use the stored peak fit as the residual's frequency reference.
        note = decodeModel(encodeModel({ ...fitted, notes: [note] })).notes[0]!
        shakuhachiBreath(x, note, fitted)
      }
    } else {
      const estimated = notePitch(x, [0, x.length], corpus.midi, corpus.midi)
      const f = mtof(estimated.midi)
      const size = 1 << 17
      const spectrum = longSpectrum(
        x,
        Math.min(x.length / 4, SR / 4),
        Math.min(x.length / 2, 1.5 * SR),
        size,
      )
      let strongest = 1
      for (let k = 2; k * f < 2000; k++)
        if (
          spectrum[Math.round((k * f * size) / SR)]! >
          spectrum[Math.round((strongest * f * size) / SR)]!
        )
          strongest = k
      const tracked = pitchTrack(x, strongest * f, f, SR)
      // A held breath is signal: the general analyser's late-note background estimate
      // must not subtract the jet. Silent padding is analysis-only, never model data.
      const padded = new Float64Array(2 * x.length + 1024)
      padded.set(x)
      const ratios = new Float64Array(padded.length).fill(1)
      ratios.set(tracked)
      note = analyseNote(padded, corpus.midi, VELOCITY[corpus.dynamic], {
        kind: 'sustained',
        grid,
        harmonic: { fundamental: f, ratios },
      })
    }
    fitted.notes.push(note)
    console.log(
      `${name} ${corpus.midi}: ${note.partials.length} harmonics, ${note.tuning.toFixed(1)} cents`,
    )
  }

  fitBreath(name, fitted)
  const bytes = encodeModel(fitted)
  if (bytes.length > 50 * 1024) throw new Error(`${name} exceeds its parameter budget`)
  writeFileSync(new URL(`../../models/flutes-${name}.bin`, import.meta.url), bytes)
  console.log(`${name}: ${bytes.length} parameter bytes`)
}

if (process.argv[1]?.endsWith('/flutes.ts')) {
  const [mode, only] = process.argv.slice(2)
  if (mode !== 'corpus' && mode !== 'models')
    throw new Error('usage: flutes.ts corpus|models [name]')
  for (const name of NAMES.filter((name) => !only || only === name)) {
    if (mode === 'corpus') corpus(name)
    else model(name)
  }
}
