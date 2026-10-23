// SPDX-License-Identifier: Apache-2.0
/**
 * Adds single-note recordings to the reference corpus (tools/analyze/audio.ts): each file
 * is decoded to mono 44.1 kHz, cut from 5 ms before its onset to 0.3 s after it stops
 * sounding (at most `--max` seconds) and written as `<dynamic>-<midi>.wav`. The pitch and
 * dynamic come from the file name, as the University of Iowa names them
 * (`Piano.ff.Bb0.aiff`, `Flute.vib.ff.C5.stereo.aif`).
 *
 * With `--split`, each file holds a run of notes (`Marimba.yarn.ff.C4B4.aif`,
 * `Guitar.mf.sulA.C3B3.mono.aif`): it is cut at its onsets and each note's pitch is
 * estimated (the run named in the file decides the octave when the estimate falls an
 * octave outside it). A pitch and dynamic already taken by an earlier file is skipped.
 * `--highpass` removes building rumble below the instrument (fourth-order, in Hz).
 *
 *   bun tools/analyze/corpus.ts <instrument> [--max 8] [--split] [--highpass 50] <file …>
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { CORPUS, SR, onset, readAudio, writeWav, type CorpusNote, type Dynamic } from './audio'
import { biquad } from '../../src/synth/instruments/voice'
import { soundingSeconds } from './score'

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

/** The dynamic and MIDI pitch in an Iowa-style file name, or null. */
export function parseName(name: string): { dynamic: Dynamic; midi: number } | null {
  const parts = basename(name).split('.')
  const dynamic = parts.find((p) => p === 'pp' || p === 'mf' || p === 'ff') as Dynamic | undefined
  const pitch = parts
    .map((p) => /^([A-G])(b|#)?(-?\d)$/.exec(p))
    .find((m): m is RegExpExecArray => m !== null)
  if (!dynamic || !pitch) return null
  const shift = pitch[2] === 'b' ? -1 : pitch[2] === '#' ? 1 : 0
  return { dynamic, midi: 12 * (Number(pitch[3]) + 1) + STEPS[pitch[1]!]! + shift }
}

/** The dynamic and the run of MIDI pitches (`C4B4`, `C5Gb5`, `C7`) in a file name, or null. */
export function parseRun(name: string): { dynamic: Dynamic; low: number; high: number } | null {
  const parts = basename(name).split('.')
  const dynamic = parts.find((p) => p === 'pp' || p === 'mf' || p === 'ff') as Dynamic | undefined
  const run = parts
    .map((p) => /^([A-G])(b|#)?(\d)(?:([A-G])(b|#)?(\d))?$/.exec(p))
    .find((m): m is RegExpExecArray => m !== null)
  if (!dynamic || !run) return null
  const midi = (step: string, accidental: string | undefined, octave: string) =>
    12 * (Number(octave) + 1) +
    STEPS[step]! +
    (accidental === 'b' ? -1 : accidental === '#' ? 1 : 0)
  const low = midi(run[1]!, run[2], run[3]!)
  return { dynamic, low, high: run[4] ? midi(run[4], run[5], run[6]!) : low }
}

/**
 * Sample positions where a new note starts: the 5 ms RMS, above `highpass` Hz (building
 * rumble rises and falls too), rises by more than `riseDb` within 20 ms while above
 * `floorDb` of the file's peak; at most one per `gap` seconds.
 */
export function onsets(x: Float64Array, highpass = 80, riseDb = 12, floorDb = -35, gap = 0.3) {
  const y = x.slice()
  biquad(y, 'highpass', highpass, Math.SQRT1_2, SR)
  biquad(y, 'highpass', highpass, Math.SQRT1_2, SR)
  const w = Math.round(0.005 * SR)
  const db: number[] = []
  for (let i = 0; i + w <= y.length; i += w) {
    let s = 0
    for (let j = i; j < i + w; j++) s += y[j]! * y[j]!
    db.push(10 * Math.log10(s / w + 1e-20))
  }
  const top = Math.max(...db)
  const found: number[] = []
  let last = -Infinity
  for (let t = 4; t < db.length; t++) {
    if (db[t]! < top + floorDb || db[t]! - db[t - 4]! < riseDb || t - last < gap / 0.005) continue
    found.push((t - 4) * w)
    last = t
  }
  return found
}

/**
 * The fundamental in Hz of a note that starts at sample 0 (McLeod's normalized square
 * difference over 30-230 ms; the first key maximum within 0.85 of the highest), or 0.
 */
export function estimatePitch(x: Float64Array, lowest = 60): number {
  const from = Math.round(0.03 * SR)
  const maxLag = Math.ceil(SR / lowest)
  const w = Math.min(Math.round(0.2 * SR), x.length - from - maxLag - 1)
  if (w < 256) return 0
  const nsdf = new Float64Array(maxLag + 2)
  for (let tau = 1; tau <= maxLag + 1; tau++) {
    let r = 0
    let m = 0
    for (let i = from; i < from + w; i++) {
      r += x[i]! * x[i + tau]!
      m += x[i]! * x[i]! + x[i + tau]! * x[i + tau]!
    }
    nsdf[tau] = m > 0 ? (2 * r) / m : 0
  }
  const peaks: number[] = []
  let tau = 1
  while (tau <= maxLag && nsdf[tau]! > 0) tau++
  for (; tau <= maxLag; tau++)
    if (nsdf[tau]! > 0 && nsdf[tau]! >= nsdf[tau - 1]! && nsdf[tau]! > nsdf[tau + 1]!)
      peaks.push(tau)
  if (!peaks.length) return 0
  const top = Math.max(...peaks.map((t) => nsdf[t]!))
  const t = peaks.find((p) => nsdf[p]! >= 0.85 * top)!
  const a = nsdf[t - 1]!
  const b = nsdf[t]!
  const c = nsdf[t + 1]!
  const den = a - 2 * b + c
  return SR / (t + (den === 0 ? 0 : (0.5 * (a - c)) / den))
}

/** One note from 5 ms before its onset to 0.3 s after it stops sounding, at most `max` s. */
function cut(x: Float64Array, max: number) {
  const note = x.subarray(onset(x))
  return note.subarray(
    0,
    Math.min(note.length, Math.round((soundingSeconds(note) + 0.3) * SR), max * SR),
  )
}

/**
 * The notes of a run of `low`..`high`, each with its estimated MIDI pitch. Extra onsets
 * (a knock, a breath) are dropped weakest first. A note takes its estimated pitch when the
 * estimate is within 30 cents of a semitone of the run, else its place in the run when the
 * count matches.
 */
function splitRun(path: string, low: number, high: number, max: number) {
  const x = readAudio(path)
  const count = high - low + 1
  const highpass = Math.min(80, 0.8 * 440 * 2 ** ((low - 69) / 12))
  const starts = onsets(x, highpass)
  const strength = (start: number) => {
    let m = 0
    for (let i = start; i < Math.min(x.length, start + Math.round(0.05 * SR)); i++)
      m = Math.max(m, Math.abs(x[i]!))
    return m
  }
  while (starts.length > count) {
    const weakest = starts.reduce((w, s, i) => (strength(s) < strength(starts[w]!) ? i : w), 0)
    starts.splice(weakest, 1)
  }
  return starts.map((start, i) => {
    const note = cut(x.subarray(start, starts[i + 1] ?? x.length), max)
    const clean = note.slice()
    biquad(clean, 'highpass', highpass, Math.SQRT1_2, SR)
    biquad(clean, 'highpass', highpass, Math.SQRT1_2, SR)
    const hz = estimatePitch(clean)
    let semitones = hz > 0 ? 69 + 12 * Math.log2(hz / 440) : NaN
    // an octave error of the estimate, if the octave inside the named run is free
    if (semitones > high + 0.5 && semitones - 12 >= low - 0.5) semitones -= 12
    if (semitones < low - 0.5 && semitones + 12 <= high + 0.5) semitones += 12
    const estimate = Math.round(semitones)
    const sure = Math.abs(semitones - estimate) < 0.3 && estimate >= low && estimate <= high
    const midi = sure ? estimate : starts.length === count ? low + i : NaN
    return { note, midi, estimate, cents: 100 * (semitones - midi) }
  })
}

function main(argv: string[]) {
  const [instrument, ...rest] = argv
  if (!instrument)
    throw new Error('usage: corpus.ts <instrument> [--max 8] [--split] [--highpass 50] <file …>')
  const maxAt = rest.indexOf('--max')
  const max = maxAt < 0 ? 8 : Number(rest.splice(maxAt, 2)[1])
  const splitAt = rest.indexOf('--split')
  if (splitAt >= 0) rest.splice(splitAt, 1)
  const highpassAt = rest.indexOf('--highpass')
  const highpass = highpassAt < 0 ? 0 : Number(rest.splice(highpassAt, 2)[1])
  const dir = join(CORPUS, instrument)
  mkdirSync(dir, { recursive: true })
  const write = (file: string, note: Float64Array) => {
    const y = note.slice()
    if (highpass > 0) {
      biquad(y, 'highpass', highpass, Math.SQRT1_2, SR)
      biquad(y, 'highpass', highpass, Math.SQRT1_2, SR)
    }
    writeWav(join(dir, file), y)
  }
  const notes: CorpusNote[] = []
  for (const path of rest) {
    if (splitAt >= 0) {
      const run = parseRun(path)
      if (!run) {
        console.warn(`skipped (no dynamic or run in the name): ${path}`)
        continue
      }
      const parts = splitRun(path, run.low, run.high, max)
      if (parts.length !== run.high - run.low + 1)
        console.warn(
          `${basename(path)}: ${parts.length} notes for a run of ${run.high - run.low + 1}`,
        )
      for (const [i, { note, midi, estimate, cents }] of parts.entries()) {
        const where = `${basename(path)} #${i + 1}`
        if (!(midi >= run.low && midi <= run.high)) {
          console.warn(`${where}: pitch ${midi} is outside the run, skipped`)
          continue
        }
        if (estimate !== midi) console.warn(`${where}: estimated ${estimate}, placed ${midi}`)
        else if (Math.abs(cents) > 30)
          console.warn(`${where}: ${midi} is ${cents.toFixed(0)} cents off`)
        if (notes.some((n) => n.midi === midi && n.dynamic === run.dynamic)) continue
        const file = `${run.dynamic}-${midi}.wav`
        write(file, note)
        notes.push({ dynamic: run.dynamic, midi, file, source: where })
      }
      continue
    }
    const id = parseName(path)
    if (!id) {
      console.warn(`skipped (no dynamic or pitch in the name): ${path}`)
      continue
    }
    const file = `${id.dynamic}-${id.midi}.wav`
    write(file, cut(readAudio(path), max))
    notes.push({ ...id, file, source: basename(path) })
  }
  notes.sort((a, b) => a.midi - b.midi || a.dynamic.localeCompare(b.dynamic))
  writeFileSync(join(dir, 'index.json'), JSON.stringify(notes, null, 1) + '\n')
  console.log(`${instrument}: ${notes.length} notes in ${dir}`)
}

if (process.argv[1]?.endsWith('corpus.ts')) main(process.argv.slice(2))
