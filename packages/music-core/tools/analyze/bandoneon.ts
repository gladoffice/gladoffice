// SPDX-License-Identifier: Apache-2.0
/**
 * Bandoneon field-reference preparation and harmonic fitting (docs/spec/music-bandoneon.md).
 * Run `bun tools/analyze/bandoneon.ts corpus|fit`. All audio remains outside the repo.
 * San Telmo's piano-contaminated cuts and the balcony's drifting low traffic tones are
 * excluded. The four retained balcony cuts constrain two pitches, not a full register.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  CORPUS,
  SAMPLES,
  SR,
  VELOCITY,
  corpusIndex,
  readAudio,
  writeWav,
  type CorpusNote,
} from './audio'
import { analyse } from './analyze'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { encodeModel, type SpectralNote } from '../../src/synth/spectral/format'
import { registerData } from '../../src/synth/data'
import { REEDS } from '../../src/synth/instruments/reeds'
import { mulberry32 } from '../../src/synth/prng'
import { spectralAudio } from './spectral-audio'
import { distance, soundingSeconds } from './score'

const folder = join(SAMPLES, 'free/bandoneon')
const file = 'archive-aporee-52765-60284-Cuarentena.mp3'
const url = 'https://archive.org/details/aporee_52765_60284'
// Stable dominant harmonic series, inspected in 8192-point / 10 ms-hop spectra.
// These are sustain excerpts; their leading edge is not a measured bellows attack.
const cuts = [
  { midi: 62, start: 33.5, end: 33.75, purity: 0.686 },
  { midi: 62, start: 43.25, end: 43.5, purity: 0.711 },
  { midi: 62, start: 46.6, end: 47.15, purity: 0.743 },
  { midi: 63, start: 48.9, end: 49.3, purity: 0.72 },
]

if (process.argv[2] === 'corpus') {
  const raw = readAudio(join(folder, file))
  biquad(raw, 'highpass', 60, Math.SQRT1_2, SR)
  raw.reverse()
  biquad(raw, 'highpass', 60, Math.SQRT1_2, SR)
  raw.reverse()
  const dir = join(CORPUS, 'bandoneon')
  mkdirSync(dir, { recursive: true })
  const notes: CorpusNote[] = cuts.map((cut, i) => {
    const name = `mf-${cut.midi}-${i + 1}.wav`
    writeWav(join(dir, name), raw.subarray(Math.round(cut.start * SR), Math.round(cut.end * SR)))
    return {
      midi: cut.midi,
      dynamic: 'mf',
      file: name,
      source: `${url}; ${file} ${cut.start.toFixed(2)}-${cut.end.toFixed(2)} s; sustain cut`,
    }
  })
  writeFileSync(join(dir, 'index.json'), JSON.stringify(notes, null, 2) + '\n')
  writeFileSync(
    join(folder, 'CUTS.json'),
    JSON.stringify(
      {
        marketSecondsKept: 0,
        marketRejected: 'Piano and multiple sustained pitches remain in every inspected candidate.',
        source: url,
        file,
        licence: 'Usage Public Domain Mark 1.0',
        secondsKept: cuts.reduce((s, c) => s + c.end - c.start, 0),
        highpassHz: 60,
        purity:
          'Mean excess power in harmonic bands / excess power at 100-6000 Hz; 10th-percentile background subtracted. This is not studio SNR or proof of no accompaniment.',
        cuts,
      },
      null,
      2,
    ) + '\n',
  )
  console.log('bandoneon: 4 cuts, 1.45 s, MIDI 62-63, one uncalibrated dynamic')
} else if (process.argv[2] === 'fit') {
  const model = analyse('bandoneon', corpusIndex('bandoneon'), { kind: 'sustained' }, console.log)
  model.bands = []
  model.releaseGrid = []
  const median = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)]!
  const notes: SpectralNote[] = []
  for (const midi of [62, 63]) {
    const takes = model.notes.filter((note) => note.midi === midi)
    const ks = [...new Set(takes.flatMap((note) => note.partials.map((p) => p.k)))].sort(
      (a, b) => a - b,
    )
    // A static median spectrum is all these sustain cuts justify. Do not learn their
    // arbitrary cut boundaries, the room tails or the crowd as a bellows envelope.
    const partials = ks.map((k) => {
      const levels = takes.flatMap((note) => {
        const partial = note.partials.find((p) => p.k === k)
        if (!partial) return []
        return Array.from(partial.env.slice(4, Math.max(5, note.sustain + 1)))
      })
      const level = median(levels)
      return {
        k,
        cents: 0,
        beatHz: 0,
        beatDb: 0,
        beatPhase: 0,
        env: Float64Array.from(model.grid, () => level),
      }
    })
    notes.push({
      midi,
      velocity: VELOCITY.mf,
      tuning: 0,
      b: 0,
      sustain: 7,
      vibratoHz: 0,
      vibratoCents: 0,
      partials,
      noise: [],
    })
  }
  // The two field pitches cannot calibrate the rest of the range. Keep the previous
  // Cottingham-inspired pulse/chamber design at unmeasured register anchors, including
  // its octave rank. These are explicitly procedural priors, not fabricated recordings.
  for (const midi of [36, 48, 60, 65, 72, 84, 91]) {
    const f = mtof(midi)
    const brightness = 0.35
    const reed = (k: number, tone: number, frequency = f) =>
      ((k % 2 ? 1 : 0.35 + 0.65 * brightness) *
        Math.exp(-0.5 * ((k * frequency) / (tone * (1 + brightness))) ** 2)) /
      k ** (1.4 - 0.4 * brightness)
    const amplitudes = Array.from({ length: Math.min(255, Math.floor(18_000 / f)) }, (_, i) => {
      const k = i + 1
      return 0.8 * reed(k, 1100) + (k % 2 ? 0 : 0.6 * reed(k / 2, 1540, 2 * f))
    })
    const rms = Math.sqrt(amplitudes.reduce((sum, a) => sum + (a * a) / 2, 0))
    const partials = amplitudes.flatMap((amplitude, i) => {
      const db = 20 * Math.log10((0.1 * amplitude) / rms)
      return db < -80
        ? []
        : [
            {
              k: i + 1,
              cents: 0,
              beatHz: 0,
              beatDb: 0,
              beatPhase: 0,
              env: Float64Array.from(model.grid, () => db),
            },
          ]
    })
    notes.push({ ...notes[0]!, midi, partials })
  }
  notes.sort((a, b) => a.midi - b.midi)
  model.notes = notes
  if (process.argv.includes('--refine')) {
    const voice = REEDS.bandoneon
    const p = Object.fromEntries(
      Object.entries(voice.params).map(([key, spec]) => [key, spec.default]),
    )
    const corpus = corpusIndex('bandoneon').map((c) => {
      const reference = spectralAudio('bandoneon', c)
      const hold = Math.max(0.1, soundingSeconds(reference) - 0.1)
      return { midi: c.midi, reference, hold }
    })
    const evaluate = () => {
      registerData('reeds-bandoneon.bin', encodeModel(model))
      return corpus.map(({ midi, reference, hold }) =>
        distance(
          voice.render({
            midi,
            f: mtof(midi),
            vel: VELOCITY.mf,
            hold,
            p,
            sr: SR,
            n: Math.ceil(voice.seconds(p, hold) * SR),
            rng: mulberry32(1),
          }),
          reference,
        ),
      )
    }
    let rows = evaluate()
    const mean = (rows: ReturnType<typeof evaluate>, key: 'envelope' | 'mfcc') =>
      rows.reduce((sum, row) => sum + row[key], 0) / rows.length
    const measured = model.notes.filter((note) => note.midi === 62 || note.midi === 63)
    measured.sort((a, b) => {
      const worst = (midi: number) =>
        Math.max(...rows.flatMap((row, i) => (corpus[i]!.midi === midi ? [row.envelope] : [])))
      return worst(b.midi) - worst(a.midi)
    })
    for (const step of [4, 2, 1, 0.5, 0.5]) {
      const previous = mean(rows, 'envelope')
      for (const note of measured) {
        for (const [low, high] of [
          [1, 2],
          [2, 3],
          [3, 6],
          [6, 12],
          [12, 256],
        ]) {
          const partials = note.partials.filter((partial) => partial.k >= low! && partial.k < high!)
          const original = partials.map((partial) => partial.env.slice())
          let chosen = 0
          for (const delta of [-step, step]) {
            partials.forEach((partial, i) => {
              partial.env = original[i]!.map((db) => db + delta)
            })
            const candidate = evaluate()
            if (
              mean(candidate, 'envelope') < mean(rows, 'envelope') &&
              mean(candidate, 'mfcc') < mean(rows, 'mfcc')
            ) {
              rows = candidate
              chosen = delta
            }
          }
          partials.forEach((partial, i) => {
            partial.env = original[i]!.map((db) => db + chosen)
          })
        }
      }
      console.log(
        `refine ${step} dB: ${mean(rows, 'envelope').toFixed(3)} / ${mean(rows, 'mfcc').toFixed(2)}`,
      )
      if (previous - mean(rows, 'envelope') < 0.005) break
    }
  }
  const bytes = encodeModel(model)
  writeFileSync(new URL('../../models/reeds-bandoneon.bin', import.meta.url), bytes)
  console.log(`bandoneon: ${bytes.length} bytes, harmonic envelopes only`)
} else throw new Error('usage: bandoneon.ts corpus|fit')
