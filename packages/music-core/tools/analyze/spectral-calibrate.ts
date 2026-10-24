// SPDX-License-Identifier: Apache-2.0
/**
 * Fit a smooth soundboard/time correction to a spectral piano, on analysed keys only.
 * The resulting small table interpolates in register, dynamic, log time and log frequency;
 * Pitch-specific stiffness and six low-mode level corrections can be fitted with --key-model. No audio or impulse response is stored.
 * bun tools/analyze/spectral-calibrate.ts piano --model <candidate.bin> --out <fitted.bin>
 *   [--iterations 3] [--keep-db 50] [--all-keys] [--key-model <full model.bin>]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SPECTRAL } from '../../src/synth/instruments/spectral'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { mulberry32 } from '../../src/synth/prng'
import { bracket, type SpectralCalibration } from '../../src/synth/spectral/calibration'
import { decodeModel, encodeModel, notePeak } from '../../src/synth/spectral/format'
import { blend, renderSpectral } from '../../src/synth/spectral/voice'
import { SR, VELOCITY, corpusIndex, soundingSeconds } from './audio'
import { melFilters } from './dsp'
import { spectralAudio } from './spectral-audio'
import { melDb } from './spectral-distance'

const argv = process.argv.slice(2)
const option = (name: string) => {
  const at = argv.indexOf(`--${name}`)
  return at < 0 ? undefined : argv[at + 1]
}
const instrument = argv[0] ?? 'piano'
const path = option('model') ?? join(import.meta.dirname, '../../models/piano.bin')
const out = option('out')
if (!out) throw new Error('choose an output model with --out')
let model = decodeModel(readFileSync(path))
const phaseRng = mulberry32(1)
const phases = Float64Array.from({ length: 255 }, () => 2 * Math.PI * phaseRng.next())
const keep = Number(option('keep-db') ?? 50)
for (const note of model.notes) {
  const floor = notePeak(note) - keep
  note.partials = note.partials.filter((partial) => Math.max(...partial.env) >= floor)
  for (const partial of note.partials) partial.phase ??= phases[partial.k - 1]!
}
const pitches =
  model.calibration?.pitches ??
  (argv.includes('--all-keys')
    ? Array.from({ length: 88 }, (_, i) => 21 + i)
    : Array.from({ length: 15 }, (_, i) => 24 + 6 * i))
const times =
  model.calibration?.times ??
  (argv.includes('--all-keys') ? [0, 160, 4000] : [0, 80, 400, 2000, 8000])
const frequencies =
  model.calibration?.frequencies ??
  (argv.includes('--all-keys')
    ? [150, 1800, 14000]
    : [70, 140, 280, 560, 1100, 2200, 4400, 8800, 16000])
const count = pitches.length * 3 * times.length * frequencies.length
model.calibration ??= { pitches, times, frequencies, levels: new Float64Array(count) }
const keyModel = option('key-model')
if (keyModel) {
  const measured = decodeModel(readFileSync(keyModel))
  const keyPitches = Array.from({ length: 88 }, (_, i) => 21 + i)
  const b = new Float64Array(keyPitches.length * 3)
  const tuning = new Float64Array(b.length)
  const levels = new Float64Array(b.length * 6)
  const grid = model.grid.findIndex((ms) => ms >= 100)
  for (let pitch = 0; pitch < keyPitches.length; pitch++)
    for (let dynamic = 0; dynamic < 3; dynamic++) {
      const midi = keyPitches[pitch]!
      const note = blend(measured, midi, dynamic)
      const interpolated = blend(model, midi, dynamic)
      const index = pitch * 3 + dynamic
      b[index] = note.b
      tuning[index] = note.tuning
      const exact = model.notes.some(
        (n) => n.midi === midi && n.velocity === [0.3, 0.6, 1][dynamic],
      )
      if (exact) continue
      for (let k = 1; k <= 6; k++) {
        const target = note.partials.find((p) => p.k === k)
        const source = interpolated.partials.find((p) => p.k === k)
        if (target && source) levels[index * 6 + k - 1] = target.env[grid]! - source.env[grid]!
      }
    }
  model.calibration.keys = { pitches: keyPitches, b, tuning, levels }
}
const iterations = Number(option('iterations') ?? 3)
if (!iterations) {
  writeFileSync(out, encodeModel(model))
  console.log(`${out}: ${encodeModel(model).length} bytes`)
  process.exit(0)
}
const timeGrid = times.map((ms) => Math.log1p(ms / 20))
const frequencyGrid = frequencies.map(Math.log2)
const melCentres = melFilters(40, 2048, SR).map((filter) => {
  let sum = 0
  let weight = 0
  filter.forEach((value, bin) => {
    sum += (value * bin * SR) / 2048
    weight += value
  })
  return sum / weight
})
const bandCoordinates = melCentres.map((hz) => bracket(frequencyGrid, Math.log2(hz)))
const coordinates = (grid: number[], value: number): [number, number][] => {
  const [lo, hi, t] = bracket(grid, value)
  return hi === lo
    ? [[lo, 1]]
    : [
        [lo, 1 - t],
        [hi, t],
      ]
}
const normalise = (x: Float64Array, samples: number) => {
  const clean = x.slice(0, 10 * SR)
  for (let pass = 0; pass < 2; pass++) biquad(clean, 'highpass', 25, Math.SQRT1_2, SR)
  const n = Math.min(clean.length, samples)
  let power = 0
  for (let i = 0; i < n; i++) power += clean[i]! ** 2
  const gain = 1 / Math.sqrt(power / n)
  return clean.map((value) => value * gain)
}
const analysed = new Set(model.notes.map((note) => `${note.midi}:${note.velocity}`))
const corpus = corpusIndex(instrument).filter(
  (note) => argv.includes('--all-keys') || analysed.has(`${note.midi}:${VELOCITY[note.dynamic]}`),
)
const references = corpus.map((note) => {
  const audio = spectralAudio(instrument, note)
  const frames = Math.floor(Math.min(audio.length, 10 * SR) / 512)
  const samples = Math.min(audio.length, 3 * SR)
  const levels = melDb(normalise(audio, samples), frames)
  const top = Math.max(...levels.map((frame) => Math.max(...frame)))
  const floors = Float64Array.from({ length: 40 }, (_, band) => {
    const sorted = levels.map((frame) => frame[band]!).sort((a, b) => a - b)
    return Math.max(top - 60, sorted[Math.floor(sorted.length * 0.1)]! + 3)
  })
  return { note, levels, floors, samples, hold: Math.max(0.1, soundingSeconds(audio) - 0.1) }
})
const params = Object.fromEntries(
  Object.entries(SPECTRAL.piano.params).map(([key, spec]) => [key, spec.default]),
)
for (let iteration = 0; iteration < iterations; iteration++) {
  model = decodeModel(encodeModel(model))
  const calibration = model.calibration as SpectralCalibration
  const sum = new Float64Array(count)
  const weights = new Float64Array(count)
  let errorSum = 0
  let weightSum = 0
  for (const { note, levels, floors, samples, hold } of references) {
    const audio = renderSpectral(
      model,
      {
        f: mtof(note.midi),
        midi: note.midi,
        vel: VELOCITY[note.dynamic],
        hold,
        p: params,
        sr: SR,
        n: Math.ceil(Math.min(SPECTRAL.piano.seconds(params, hold), 10.03) * SR),
        rng: mulberry32(1),
      },
      89,
    )
    const actual = melDb(normalise(audio, samples), levels.length)
    const dynamic = ['pp', 'mf', 'ff'].indexOf(note.dynamic)
    const pitchCoordinates = coordinates(pitches, note.midi)
    levels.forEach((reference, frame) => {
      const ms = ((frame * 512 + 1024) * 1000) / SR
      const timeCoordinates = coordinates(timeGrid, Math.log1p(ms / 20))
      reference.forEach((db, band) => {
        const confidence = Math.max(0, db - floors[band]!)
        if (confidence <= 0) return
        const error = Math.max(
          -12,
          Math.min(12, db - Math.max(actual[frame]![band]!, floors[band]!)),
        )
        errorSum += confidence * error ** 2
        weightSum += confidence
        const [lo, hi, t] = bandCoordinates[band]!
        const frequencyCoordinates: [number, number][] =
          hi === lo
            ? [[lo, 1]]
            : [
                [lo, 1 - t],
                [hi, t],
              ]
        for (const [pitch, pw] of pitchCoordinates)
          for (const [time, tw] of timeCoordinates)
            for (const [frequency, fw] of frequencyCoordinates) {
              const index =
                ((pitch * 3 + dynamic) * times.length + time) * frequencies.length + frequency
              const weight = pw * tw * fw * confidence
              sum[index] = sum[index]! + weight * error
              weights[index] = weights[index]! + weight
            }
      })
    })
  }
  calibration.levels.forEach((db, index) => {
    const step = weights[index]! > 0 ? (0.7 * sum[index]!) / weights[index]! : 0
    calibration.levels[index] = Math.max(-12, Math.min(12, db + step))
  })
  console.log(
    `iteration ${iteration + 1}: weighted residual ${Math.sqrt(errorSum / weightSum).toFixed(3)} dB (${corpus.length} training notes)`,
  )
  writeFileSync(out, encodeModel(model))
  const snapshots = option('snapshots')
  if (snapshots) {
    mkdirSync(snapshots, { recursive: true })
    writeFileSync(join(snapshots, `${iteration + 1}.bin`), encodeModel(model))
  }
}
const bytes = encodeModel(model)
writeFileSync(out, bytes)
console.log(`${out}: ${bytes.length} bytes, ${count} calibration coefficients`)
