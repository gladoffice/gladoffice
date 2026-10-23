// SPDX-License-Identifier: Apache-2.0
/**
 * Fit reed winds with the sustained spectral analyser. Some trimmed references already
 * sound in the first 5 ms: attackStart then mistakes a later breath for the attack
 * (Iowa clarinet pp G#4). A 15 ms silent lead-in lets it detect that initial rise.
 *
 * bun tools/analyze/winds.ts <corpus> <output.bin> [--repair <existing.bin>]
 *   [--floor 52] [--compact]
 * Repair retains the existing analyses and only refits notes with that late onset.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { analyseNote, attackStart } from './analyze'
import { SR, VELOCITY, corpusAudio, corpusIndex } from './audio'
import {
  GRID_MS,
  RELEASE_MS,
  bandCentres,
  decodeModel,
  encodeModel,
  notePeak,
  type SpectralModel,
} from '../../src/synth/spectral/format'

const args = process.argv.slice(2)
const [corpus, output] = args
if (!corpus || !output)
  throw new Error('usage: winds.ts <corpus> <output.bin> [--repair <existing.bin>]')
const repairAt = args.indexOf('--repair')
const repair = repairAt >= 0
const floorAt = args.indexOf('--floor')
const floor = floorAt < 0 ? 55 : Number(args[floorAt + 1])
const model: SpectralModel = repair
  ? decodeModel(readFileSync(args[repairAt + 1]!))
  : { kind: 'sustained', grid: GRID_MS, releaseGrid: RELEASE_MS, bands: bandCentres(), notes: [] }

for (const note of corpusIndex(corpus)) {
  const audio = corpusAudio(corpus, note)
  const late = attackStart(audio) > SR / 4
  if (repair && !late) continue
  let recording = audio
  if (late) {
    const lead = Math.round(0.015 * SR)
    recording = new Float64Array(audio.length + lead)
    recording.set(audio, lead)
  }
  const fitted = analyseNote(recording, note.midi, VELOCITY[note.dynamic], { kind: 'sustained' })
  if (repair) {
    const at = model.notes.findIndex((n) => n.midi === note.midi && n.velocity === fitted.velocity)
    model.notes[at] = fitted
  } else model.notes.push(fitted)
  console.log(
    `${note.dynamic} ${note.midi}: ${fitted.partials.length} partials${late ? ', onset repaired' : ''}`,
  )
}

model.notes.sort((a, b) => a.midi - b.midi || a.velocity - b.velocity)
for (const note of model.notes) {
  const peak = notePeak(note)
  note.partials = note.partials.filter((partial) => Math.max(...partial.env) >= peak - floor)
}
// Saxophone keeps both articulations below 50 KB by thinning attack and release knots,
// retaining the sustained envelopes and partials down to 52 dB below the peak.
if (args.includes('--compact')) {
  const grid = model.grid.map((_, i) => i).filter((i) => ![1, 2, 4, 6, 8].includes(i))
  const release = model.releaseGrid.map((_, i) => i).filter((i) => [0, 3, 5, 7, 10].includes(i))
  for (const note of model.notes) {
    note.sustain = grid.indexOf(note.sustain)
    for (const partial of note.partials) {
      partial.env = Float64Array.from(grid, (i) => partial.env[i]!)
      partial.release = Float64Array.from(release, (i) => partial.release![i]!)
    }
    note.noise = note.noise.map((env) => Float64Array.from(grid, (i) => env[i]!))
  }
  model.grid = grid.map((i) => model.grid[i]!)
  model.releaseGrid = release.map((i) => model.releaseGrid[i]!)
}
const bytes = encodeModel(model)
writeFileSync(output, bytes)
console.log(`${output}: ${model.notes.length} notes, ${bytes.length} bytes`)
