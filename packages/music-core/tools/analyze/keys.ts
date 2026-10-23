// SPDX-License-Identifier: Apache-2.0
/** Fit free modes and shaped attack noise; run: bun tools/analyze/keys.ts <corpus> [every]. */
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bandCentres } from '../../src/synth/spectral/format'
import {
  decodeKeys,
  encodeKeys,
  type KeyModel,
  type KeyNote,
} from '../../src/synth/instruments/keys-model'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { CORPUS, SR, VELOCITY, corpusIndex, type CorpusNote } from './audio'
import { amplitudeDb, demodulate, longSpectrum, sampleGrid, subtract } from './spectral-partials'
import { noiseBands } from './spectral-noise'

const GRID = [0, 3, 7, 15, 30, 60, 100, 180, 320, 560, 1000, 1800, 3200, 5600, 8000]
const BANDS = bandCentres(12, 100, 16000, 350)

/** The corpus is mono PCM WAV; avoid a new ffmpeg process for every fitted note. */
function corpusWave(instrument: string, note: CorpusNote): Float64Array {
  const bytes = readFileSync(join(CORPUS, instrument, note.file))
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.length)
  let bits = 0
  for (let at = 12; at + 8 <= bytes.length;) {
    const kind = bytes.toString('ascii', at, at + 4)
    const length = view.getUint32(at + 4, true)
    if (kind === 'fmt ') {
      if (view.getUint16(at + 10, true) !== 1 || view.getUint32(at + 12, true) !== SR)
        throw new Error('keys analysis requires mono 44.1 kHz corpus WAV files')
      bits = view.getUint16(at + 22, true)
    }
    if (kind === 'data') {
      if (bits !== 16 && bits !== 24) throw new Error('keys analysis requires 16 or 24 bit PCM')
      const step = bits / 8
      return Float64Array.from({ length: Math.min(length / step, 4 * SR) }, (_, i) => {
        const p = at + 8 + i * step
        if (bits === 16) return view.getInt16(p, true) / 32768
        const value = bytes[p]! | (bytes[p + 1]! << 8) | (bytes[p + 2]! << 16)
        return ((value << 8) >> 8) / 8388608
      })
    }
    at += 8 + length + (length % 2)
  }
  throw new Error('keys analysis requires a PCM data chunk')
}

function analyse(instrument: string, note: CorpusNote): KeyNote {
  const x = corpusWave(instrument, note)
  biquad(x, 'highpass', Math.min(60, mtof(note.midi) / 3), Math.SQRT1_2, SR)
  x.reverse()
  biquad(x, 'highpass', Math.min(60, mtof(note.midi) / 3), Math.SQRT1_2, SR)
  x.reverse()
  const rms = Math.sqrt(
    x.subarray(0, SR / 2).reduce((s, v) => s + v * v, 0) / Math.min(x.length, SR / 2),
  )
  const gain = 0.13 / rms
  const gainDb = 20 * Math.log10(gain)
  const size = 1 << 17
  const binHz = SR / size
  const db = longSpectrum(x, Math.round(0.008 * SR), Math.min(x.length, Math.round(0.8 * SR)), size)
  const peaks: { hz: number; db: number }[] = []
  const nominal = mtof(note.midi)
  let top = -Infinity
  for (let i = Math.ceil((nominal * 0.7) / binHz); i < Math.floor(18000 / binHz); i++)
    top = Math.max(top, db[i]!)
  for (let i = Math.ceil((nominal * 0.7) / binHz); i < Math.floor(18000 / binHz); i++) {
    if (db[i]! < top - 48) continue
    if (db[i]! <= db[i - 1]! || db[i]! < db[i + 1]!) continue
    const around = Array.from(db.subarray(Math.max(0, i - 80), i + 81)).sort((a, b) => a - b)
    if (db[i]! < around[around.length >> 1]! + 14) continue
    const a = db[i - 1]!,
      b = db[i]!,
      c = db[i + 1]!
    const delta = (0.5 * (a - c)) / (a - 2 * b + c)
    peaks.push({ hz: (i + delta) * binHz, db: b - 0.25 * (a - c) * delta })
  }
  const chosen = peaks
    .filter((p) => p.db >= top - 48)
    .sort((a, b) => b.db - a.db)
    .filter((p, i, a) => !a.slice(0, i).some((q) => Math.abs(p.hz - q.hz) < 16))
    .slice(0, instrument === 'harpsichord' ? 48 : 16)
    .sort((a, b) => a.hz - b.hz)
  // A quiet neighbouring bar must not set the tuning; broad fast treble modes still
  // need a fundamental when they fail the long-spectrum prominence threshold.
  let fundamentalBin = Math.round(nominal / binHz)
  for (let i = Math.ceil((nominal * 0.92) / binHz); i <= Math.floor((nominal * 1.08) / binHz); i++)
    if (db[i]! > db[fundamentalBin]!) fundamentalBin = i
  const left = db[fundamentalBin - 1]!
  const centre = db[fundamentalBin]!
  const right = db[fundamentalBin + 1]!
  const shift = (0.5 * (left - right)) / (left - 2 * centre + right)
  const fundamental = (fundamentalBin + shift) * binHz
  for (let i = chosen.length - 1; i >= 0; i--)
    if (Math.abs(chosen[i]!.hz - fundamental) < 16) chosen.splice(i, 1)
  chosen.push({ hz: fundamental, db: centre })
  const residual = x.slice()
  const envelope = (db: Float64Array, resolution: number) => {
    const env = Array.from(sampleGrid(db, GRID, resolution), (v) => v + gainDb)
    // Continue a measured decay beyond a short file; never continue its room noise.
    const end = Math.min(db.length - 30, 1600)
    let last = -1
    for (let j = 0; j < GRID.length; j++) if (GRID[j]! < end) last = j
    if (last >= 2) {
      const slope = Math.min(
        -0.003,
        (env[last]! - env[last - 1]!) / (GRID[last]! - GRID[last - 1]!),
      )
      for (let j = last + 1; j < GRID.length; j++)
        if (GRID[j]! >= db.length - 10) env[j] = env[last]! + slope * (GRID[j]! - GRID[last]!)
    }
    return env
  }
  const modes = chosen
    .map((p) => {
      const gap = Math.min(180, ...chosen.filter((q) => q !== p).map((q) => Math.abs(q.hz - p.hz)))
      const z = demodulate(x, p.hz, gap, SR)
      subtract(residual, z, p.hz, SR)
      return { ratio: p.hz / fundamental, env: envelope(amplitudeDb(z, 0, SR), 1500 / gap) }
    })
    .filter((p) => Math.max(...p.env) > -75)
    // Chromatic runs retain neighbouring bars ringing under the next strike. A bar,
    // plate or tine's next bending mode lies well above this fundamental region.
    .filter((p) => instrument === 'harpsichord' || Math.abs(p.ratio - 1) < 0.01 || p.ratio >= 1.3)
  const noise = noiseBands(residual, 0, SR, BANDS)
  return {
    midi: note.midi,
    velocity: VELOCITY[note.dynamic],
    modes,
    noise: noise.db.map((db) => envelope(db, noise.resolution)),
  }
}

const [instrument, step = '2'] = process.argv.slice(2)
if (!instrument) throw new Error('usage: keys.ts <corpus> [every]')
const all = corpusIndex(instrument)
const onlyAt = process.argv.indexOf('--notes')
const only = onlyAt >= 0 ? process.argv[onlyAt + 1]!.split(',').map(Number) : null
const low = Math.min(...all.map((q) => q.midi))
const high = Math.max(...all.map((q) => q.midi))
const notes = all
  .filter((q) =>
    only ? only.includes(q.midi) : (q.midi - low) % Number(step) === 0 || q.midi === high,
  )
  .sort((a, b) => a.midi - b.midi || VELOCITY[a.dynamic] - VELOCITY[b.dynamic])
const path = join(import.meta.dirname, '../../models', `keys-${instrument}.bin`)
const model: KeyModel = only
  ? decodeKeys(readFileSync(path))
  : { grid: GRID, bands: BANDS, notes: [] }
for (const note of notes) {
  const result = analyse(instrument, note)
  model.notes = model.notes.filter((q) => q.midi !== result.midi || q.velocity !== result.velocity)
  model.notes.push(result)
  console.log(`${note.dynamic} ${note.midi}: ${result.modes.length} modes`)
}
const bytes = encodeKeys(model)
if (bytes.length >= 50 * 1024) throw new Error(`${bytes.length} bytes: increase pitch step`)
model.notes.sort((a, b) => a.midi - b.midi || a.velocity - b.velocity)
writeFileSync(path, encodeKeys(model))
console.log(`${instrument}: ${notes.length} notes, ${bytes.length} bytes`)
