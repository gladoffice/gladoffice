// SPDX-License-Identifier: Apache-2.0
/**
 * Compare compact low-brass models against the same Iowa notes before keeping one.
 * First analyse with analyze.ts --kind sustained --out <raw.bin>, then:
 *   bun tools/analyze/low-brass.ts <trombone|tuba> <raw.bin> <corpus> [<replacement-pp.bin>]
 * Add --refine-noise to refine an already selected model instead of repeating the sweep.
 * The optional pp model replaces the incorrectly segmented original tuba pp notes.
 * Only parameter models are written to models/; recordings remain outside the repo.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { registerData } from '../../src/synth/data'
import { LOW_BRASS } from '../../src/synth/instruments/low-brass'
import { mtof } from '../../src/synth/instruments/voice'
import { mulberry32 } from '../../src/synth/prng'
import { decodeModel, encodeModel, notePeak, SILENT_DB } from '../../src/synth/spectral/format'
import { corpusAudio, corpusIndex, SR, VELOCITY, soundingSeconds } from './audio'
import { distance } from './score'

const refineNoise = process.argv.includes('--refine-noise')
const [preset, raw, corpus, replacement] = process.argv
  .slice(2)
  .filter((a) => a !== '--refine-noise')
if ((preset !== 'trombone' && preset !== 'tuba') || !raw || !corpus)
  throw new Error('usage: low-brass.ts <trombone|tuba> <raw.bin> <corpus> [<replacement-pp.bin>]')

const measured = decodeModel(readFileSync(raw))
if (replacement) {
  measured.notes = [
    ...measured.notes.filter((note) => note.velocity !== 0.3),
    ...decodeModel(readFileSync(replacement)).notes,
  ]
}
const refs = corpusIndex(corpus).map((note) => ({ note, audio: corpusAudio(corpus, note) }))
const voice = LOW_BRASS[preset]
const p = Object.fromEntries(Object.entries(voice.params).map(([key, spec]) => [key, spec.default]))
let best = Infinity
let winner: Uint8Array | undefined
let winningLabel = ''
let winningRows: { midi: number; dynamic: string; envelope: number; mfcc: number }[] = []

function score(bytes: Uint8Array, { note, audio }: (typeof refs)[number]) {
  registerData(`${preset}.bin`, bytes)
  const hold = Math.max(0.1, soundingSeconds(audio) - 0.1)
  const n = Math.ceil(voice.seconds(p, hold) * SR)
  const vel = VELOCITY[note.dynamic]
  const output = voice.render({
    f: mtof(note.midi),
    midi: note.midi,
    hold,
    vel,
    p,
    sr: SR,
    n,
    rng: mulberry32(1),
  })
  return { midi: note.midi, dynamic: note.dynamic, ...distance(output, audio) }
}

for (const keepDb of refineNoise ? [55] : [55, 45, 40]) {
  const model = {
    ...measured,
    notes: measured.notes.map((note) => ({
      ...note,
      b: 0,
      partials: note.partials
        .filter((partial) => Math.max(...partial.env) >= notePeak(note) - keepDb)
        .map((partial) => ({ ...partial, cents: 0 })),
    })),
  }
  // Compare weak-partial cutoffs before trading detail for bytes and oscillator work.
  const bytes = encodeModel(model)
  if (bytes.length > 50_000) {
    console.log(JSON.stringify({ keepDb, bytes: bytes.length, skipped: 'size' }))
    continue
  }
  const rows = refs.map((ref) => score(bytes, ref))
  const envelope = rows.reduce((s, r) => s + r.envelope, 0) / rows.length
  const mfcc = rows.reduce((s, r) => s + r.mfcc, 0) / rows.length
  const label = `harmonic-${keepDb}`
  console.log(JSON.stringify({ label, bytes: bytes.length, envelope, mfcc, rows }))
  if (envelope < best) {
    best = envelope
    winner = bytes
    winningLabel = label
    winningRows = rows
  }
}
if (!winner) throw new Error('No model fits the 50,000-byte budget')
if (refineNoise) {
  const model = decodeModel(winner)
  // Calibrate the residual on the six worst notes, keeping only measured improvements.
  // A band model cannot reproduce every lip transient; its overall level can be fitted.
  for (const row of [...winningRows].sort((a, b) => b.envelope - a.envelope).slice(0, 6)) {
    const ref = refs.find(({ note }) => note.midi === row.midi && note.dynamic === row.dynamic)!
    const note = model.notes.find(
      (n) => n.midi === row.midi && n.velocity === VELOCITY[ref.note.dynamic],
    )!
    const original = note.noise
    let closest = row
    let chosen = 0
    const tryGain = (db: number) => {
      note.noise = original.map((band) =>
        band.map((level) => (level <= SILENT_DB ? level : level + db)),
      )
      const trial = score(encodeModel(model), ref)
      if (trial.envelope < closest.envelope) {
        closest = trial
        chosen = db
        return true
      }
      return false
    }
    for (const db of [-6, -3, 3, 6]) tryGain(db)
    const coarse = chosen
    for (const db of [coarse - 1.5, coarse + 1.5]) tryGain(db)
    if (Math.abs(chosen) > 6) {
      const direction = Math.sign(chosen)
      while (tryGain(chosen + direction * 1.5)) {
        // Follow an improving boundary gain until the measured distance rises.
      }
    }
    note.noise = original.map((band) =>
      band.map((level) => (level <= SILENT_DB ? level : level + chosen)),
    )
    console.log(
      JSON.stringify({
        midi: row.midi,
        dynamic: row.dynamic,
        noiseDb: chosen,
        before: row.envelope,
        after: closest.envelope,
      }),
    )
    Object.assign(row, closest)
  }
  winner = encodeModel(model)
  best = winningRows.reduce((sum, row) => sum + row.envelope, 0) / winningRows.length
  winningLabel = 'refined-noise'
  console.log(
    JSON.stringify({
      label: winningLabel,
      envelope: best,
      mfcc: winningRows.reduce((sum, row) => sum + row.mfcc, 0) / winningRows.length,
      rows: winningRows,
    }),
  )
}
const out = join(import.meta.dirname, '../../models', `${preset}.bin`)
writeFileSync(out, winner)
console.log(`${preset}: ${winningLabel}, ${best.toFixed(3)} dB, ${winner.length} bytes -> ${out}`)
