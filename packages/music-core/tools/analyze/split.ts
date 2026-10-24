// SPDX-License-Identifier: Apache-2.0
/**
 * Splits University of Iowa recordings that hold several notes or strokes into single
 * notes for the reference corpus (tools/analyze/audio.ts).
 *
 *   bun tools/analyze/split.ts notes <out dir> <file …>
 *
 * cuts each chromatic run (`Flute.vib.mf.C4B4.aiff`, `Violin.arco.pp.sulG.G3B3.aiff`) at
 * the silences between its notes and writes every note as `<out dir>/<name>.wav`, the run
 * in the name replaced by the note (`Flute.vib.mf.Db4.wav`), from 5 ms before its attack.
 * Each note's pitch is estimated (YIN); aperiodic stretches (bow or breath noise) are left
 * out and the rest are matched in order to the run's semitones (alignRun). Each note's
 * estimate and its distance from the semitone are printed.
 *
 *   bun tools/analyze/split.ts corpus <instrument> [--max 8] <note file …>
 *
 * builds the corpus from such notes as corpus.ts does, without moving their start: a note
 * cut out of a run has no silence before it for onset() to measure the noise against.
 *
 *   bun tools/analyze/split.ts hits <instrument> [--max 8] <file …>
 *
 * writes the first stroke (a stretch peaking within 6 dB of the loudest) of each
 * unpitched recording (`18crash.stick.normal.ff.aif`) into the corpus with the file's
 * dynamic, at the pitch in its name if it has one (a drum preset picks its stroke by MIDI
 * pitch: `Tabla.na.mf.C4.wav`), else MIDI 60; the source names the stroke. Recordings of
 * a second or more whose stroke stands less than 18 dB above their noise are skipped.
 *
 * Both corpus modes replace the instrument's index.json.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import {
  CORPUS,
  SR,
  readAudio,
  soundingSeconds,
  writeWav,
  type CorpusNote,
  type Dynamic,
} from './audio'
import { parseName } from './corpus'

const STEPS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
const NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'Gb', 'G', 'Ab', 'A', 'Bb', 'B']
const PITCH = /^([A-G])(b|#)?(\d)(?:([A-G])(b|#)?(\d))?$/

const midiOf = (step: string, accidental: string | undefined, octave: string) =>
  12 * (Number(octave) + 1) + STEPS[step]! + (accidental === 'b' ? -1 : accidental === '#' ? 1 : 0)

/** `61` → `Db4`, as Iowa spells pitches. */
export const noteName = (midi: number) => `${NAMES[midi % 12]}${Math.floor(midi / 12) - 1}`

/** A file name's dot-separated parts, trimmed (some Iowa names hold a stray space). */
const partsOf = (path: string) =>
  basename(path, extname(path))
    .split('.')
    .map((p) => p.trim())

export const dynamicOf = (path: string) =>
  partsOf(path).find((p): p is Dynamic => p === 'pp' || p === 'mf' || p === 'ff')

/** The run of MIDI pitches a name holds (`C4B4`, `Db7`) and the part's index, or null. */
export function runOf(path: string): { low: number; high: number; at: number } | null {
  const parts = partsOf(path)
  for (let at = 0; at < parts.length; at++) {
    const m = PITCH.exec(parts[at]!)
    if (!m) continue
    const low = midiOf(m[1]!, m[2], m[3]!)
    return { low, high: m[4] ? midiOf(m[4], m[5], m[6]!) : low, at }
  }
  return null
}

/**
 * Sounding stretches `[start, end)` in samples, in 10 ms steps: the centred 50 ms RMS
 * (longer than a period of the lowest notes) above the higher of 45 dB below the peak and
 * 15 dB above the noise floor (when there is silence) and not in a valley; gaps under
 * `bridge` seconds bridged unless a valley parts them, stretches under `shortest` seconds
 * dropped. Each start lies 5 ms before the attack, the first 5 ms above that level and
 * within 25 dB of the stretch's peak: the whole recording knows its noise floor better
 * than a cut-out note does.
 */
export function segments(x: Float64Array, bridge = 0.12, shortest = 0.15): [number, number][] {
  const w = Math.round(0.01 * SR)
  const db: number[] = []
  for (let i = 0; i + w <= x.length; i += w) {
    let s = 0
    const from = Math.max(0, i - 2 * w)
    const to = Math.min(x.length, i + 3 * w)
    for (let j = from; j < to; j++) s += x[j]! * x[j]!
    db.push(10 * Math.log10(s / (to - from) + 1e-20))
  }
  const peak = Math.max(...db)
  // the hiss, not the digital silence some runs were edited with
  const heard = db.filter((v) => v > -150).sort((a, b) => a - b)
  const noise = heard[Math.floor(heard.length * 0.05)] ?? peak
  // 15 dB above the noise between notes, unless the notes leave no silence between them
  const above = Math.min(15, (peak - noise) / 2)
  const threshold = peak - noise > 25 ? Math.max(noise + above, peak - 45) : peak - 45
  const span = (from: number, to: number) => Math.max(...db.slice(Math.max(0, from), to))
  // a valley 15 dB below the loudest 0.4 s on both sides parts two notes played without a
  // silence between them (some runs were edited that way)
  const valley = db.map(
    (v, t) =>
      v <= Math.min(...db.slice(Math.max(0, t - 10), t + 11)) &&
      v <= Math.min(span(t - 40, t), span(t + 1, t + 41)) - 15,
  )
  const found: [number, number][] = []
  let start = -1
  let parted = false
  db.forEach((v, t) => {
    const on = v >= threshold && !valley[t]
    if (on && start < 0) start = t
    if ((!on || t === db.length - 1) && start >= 0) {
      const last = found[found.length - 1]
      if (last && !parted && start - last[1] < bridge / 0.01) last[1] = t
      else found.push([start, t])
      start = -1
      parted = false
    }
    if (valley[t]) parted = true
  })
  // each start moved to 5 ms before the first 5 ms frame above the threshold and within
  // 25 dB of the stretch's peak (breath or key noise can precede a soft note by 0.5 s),
  // never back past the previous stretch
  const kept = found.filter(([a, b]) => b - a >= shortest / 0.01)
  const h = Math.round(0.005 * SR)
  return kept.map(([a, b], i): [number, number] => {
    const earliest = Math.max(i ? kept[i - 1]![1] * w : 0, a * w - 3 * w)
    const level = Math.max(threshold, span(a, b) - 25)
    let at = earliest
    for (; at + h <= b * w; at += h) {
      let s = 0
      for (let j = at; j < at + h; j++) s += x[j]! * x[j]!
      if (10 * Math.log10(s / h + 1e-20) >= level) break
    }
    return [Math.max(earliest, at - h), b * w]
  })
}

/**
 * YIN fundamental (Hz) of the frame at `at`, searched between `low` and `high` Hz, and its
 * aperiodicity (0 = periodic), or f 0 when the frame does not fit.
 */
export function yin(x: Float64Array, at: number, low: number, high: number) {
  const maxLag = Math.ceil(SR / low)
  const minLag = Math.max(2, Math.floor(SR / high))
  const w = Math.max(1024, maxLag)
  if (at + w + maxLag + 1 > x.length) return { f: 0, aperiodicity: 1 }
  const d = new Float64Array(maxLag + 2)
  for (let tau = 1; tau <= maxLag + 1; tau++) {
    let s = 0
    for (let j = at; j < at + w; j++) {
      const v = x[j]! - x[j + tau]!
      s += v * v
    }
    d[tau] = s
  }
  // cumulative mean normalised difference
  let sum = 0
  const c = new Float64Array(maxLag + 2).fill(1)
  for (let tau = 1; tau <= maxLag + 1; tau++) {
    sum += d[tau]!
    c[tau] = sum > 0 ? (d[tau]! * tau) / sum : 1
  }
  let best = -1
  for (let tau = minLag; tau <= maxLag; tau++) {
    if (c[tau]! < 0.15) {
      while (tau < maxLag && c[tau + 1]! < c[tau]!) tau++
      best = tau
      break
    }
  }
  if (best < 0) {
    best = minLag
    for (let tau = minLag; tau <= maxLag; tau++) if (c[tau]! < c[best]!) best = tau
  }
  const [a, b, e] = [c[best - 1]!, c[best]!, c[best + 1]!]
  const shift = a + e - 2 * b !== 0 ? (0.5 * (a - e)) / (a + e - 2 * b) : 0
  return { f: SR / (best + Math.max(-0.5, Math.min(0.5, shift))), aperiodicity: b }
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12)
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0

/** The median YIN pitch (fractional MIDI) over the middle half of a note, or NaN. */
export function notePitch(
  x: Float64Array,
  [start, end]: [number, number],
  low: number,
  high: number,
) {
  const estimates: { midi: number; aperiodicity: number }[] = []
  for (let k = 1; k <= 5; k++) {
    const at = Math.round(start + (end - start) * (0.25 + k * 0.08))
    const { f, aperiodicity } = yin(x, at, hz(low - 13), hz(high + 13))
    if (f > 0) estimates.push({ midi: 69 + 12 * Math.log2(f / 440), aperiodicity })
  }
  return {
    midi: estimates.length ? median(estimates.map((e) => e.midi)) : NaN,
    aperiodicity: estimates.length ? median(estimates.map((e) => e.aperiodicity)) : 1,
  }
}

/** `estimate` moved by whole octaves to lie nearest `midi` (pitch trackers jump octaves). */
const folded = (estimate: number, midi: number) =>
  estimate + 12 * Math.round((midi - estimate) / 12)

/**
 * The run's semitone for each estimated pitch (null: left out), in order: the ascending
 * assignment with the least squared error in semitones, where leaving out a note or a
 * named semitone costs as much as a semitone of error.
 */
export function alignRun(estimates: number[], low: number, high: number): (number | null)[] {
  const n = estimates.length
  const m = high - low + 1
  const cost = Array.from({ length: n + 1 }, (_, i) =>
    Float64Array.from({ length: m + 1 }, (_, j) => i + j),
  )
  for (let i = 1; i <= n; i++)
    for (let j = 1; j <= m; j++) {
      const e = folded(estimates[i - 1]!, low + j - 1) - (low + j - 1)
      cost[i]![j] = Math.min(
        cost[i - 1]![j]! + 1,
        cost[i]![j - 1]! + 1,
        cost[i - 1]![j - 1]! + e * e,
      )
    }
  const out: (number | null)[] = new Array(n).fill(null)
  for (let i = n, j = m; i > 0 && j > 0;) {
    const e = folded(estimates[i - 1]!, low + j - 1) - (low + j - 1)
    if (cost[i]![j] === cost[i - 1]![j - 1]! + e * e) out[--i] = low + --j
    else if (cost[i]![j] === cost[i - 1]![j]! + 1) i--
    else j--
  }
  return out
}

/**
 * `[from, to)` narrowed to the take around the sounding `[start, end)`: some runs were
 * edited with digital silence between notes, and its exact zeros (10 ms or more) would
 * pull a noise floor taken from the file down to nothing.
 */
export function take(x: Float64Array, from: number, to: number, start: number, end: number) {
  const run = Math.round(0.01 * SR)
  let zeros = 0
  for (let i = start - 1; i >= from; i--) {
    zeros = x[i] === 0 ? zeros + 1 : 0
    if (zeros >= run) {
      from = i + zeros
      break
    }
  }
  zeros = 0
  for (let i = end; i < to; i++) {
    zeros = x[i] === 0 ? zeros + 1 : 0
    if (zeros >= run) {
      to = i - zeros + 1
      break
    }
  }
  return x.subarray(from, to)
}

/** Segments this aperiodic are noise between notes (bow, breath, keys), not notes. */
const NOISE = 0.35

function splitNotes(out: string, files: string[]) {
  mkdirSync(out, { recursive: true })
  for (const path of files) {
    const run = runOf(path)
    if (!run || !dynamicOf(path)) {
      console.warn(`skipped (no dynamic or run in the name): ${path}`)
      continue
    }
    const x = readAudio(path)
    const found = segments(x)
    const pitches = found.map((segment) => notePitch(x, segment, run.low, run.high))
    const tonal = pitches.flatMap((p, i) => (p.aperiodicity < NOISE ? [i] : []))
    const midis = alignRun(
      tonal.map((i) => pitches[i]!.midi),
      run.low,
      run.high,
    )
    found.forEach((segment, i) => {
      const est = pitches[i]!
      const midi = midis[tonal.indexOf(i)] ?? null
      const label = `${basename(path)} #${i + 1}: est ${est.midi.toFixed(2)} (ap ${est.aperiodicity.toFixed(2)})`
      if (midi === null) {
        console.warn(`${label}: left out (${est.aperiodicity < NOISE ? 'no semitone' : 'noise'})`)
        return
      }
      const cents = Math.round((folded(est.midi, midi) - midi) * 100)
      const parts = partsOf(path)
      parts[run.at] = noteName(midi)
      const name = parts.filter((p) => p !== 'stereo' && p !== 'mono').join('.') + '.wav'
      const from = segment[0]
      const to = i + 1 < found.length ? found[i + 1]![0] - Math.round(0.02 * SR) : x.length
      writeWav(join(out, name), take(x, from, to, segment[0], segment[1]), 16)
      const octave = Math.round((est.midi - midi) / 12) ? ' (octave folded)' : ''
      console.log(
        `${label} -> ${name} (${cents} cents${octave})${Math.abs(cents) > 50 ? ' CHECK' : ''}`,
      )
    })
    const missing = run.high - run.low + 1 - midis.filter((v) => v !== null).length
    if (missing) console.warn(`${basename(path)}: ${missing} named semitone(s) not found`)
  }
}

/** `note` up to 0.3 s after it stops sounding (at most `max` s) as `<dir>/<file>`. */
function writeNote(dir: string, file: string, note: Float64Array, max: number) {
  const length = Math.min(note.length, Math.round((soundingSeconds(note) + 0.3) * SR), max * SR)
  writeWav(join(dir, file), note.subarray(0, length))
  return length / SR
}

function writeIndex(instrument: string, notes: CorpusNote[]) {
  notes.sort(
    (a, b) => a.midi - b.midi || a.dynamic.localeCompare(b.dynamic) || a.file.localeCompare(b.file),
  )
  writeFileSync(join(CORPUS, instrument, 'index.json'), JSON.stringify(notes, null, 1) + '\n')
  console.log(`${instrument}: ${notes.length} notes in ${join(CORPUS, instrument)}`)
}

function buildCorpus(instrument: string, files: string[], max: number) {
  const dir = join(CORPUS, instrument)
  mkdirSync(dir, { recursive: true })
  const notes: CorpusNote[] = []
  for (const path of files) {
    const id = parseName(path)
    if (!id) {
      console.warn(`skipped (no dynamic or pitch in the name): ${path}`)
      continue
    }
    const file = `${id.dynamic}-${id.midi}.wav`
    writeNote(dir, file, readAudio(path), max)
    notes.push({ ...id, file, source: basename(path) })
  }
  writeIndex(instrument, notes)
}

/** How far the loudest 50 ms stands above the noise floor (5th percentile, digital silence left out), dB. */
function clearance(x: Float64Array): number {
  const w = Math.round(0.05 * SR)
  const db: number[] = []
  for (let i = 0; i + w <= x.length; i += w) {
    let s = 0
    for (let j = i; j < i + w; j++) s += x[j]! * x[j]!
    if (s > 0) db.push(10 * Math.log10(s / w))
  }
  db.sort((a, b) => a - b)
  return db.length ? db[db.length - 1]! - db[Math.floor(db.length * 0.05)]! : 0
}

function splitHits(instrument: string, files: string[], max: number) {
  const dir = join(CORPUS, instrument)
  mkdirSync(dir, { recursive: true })
  const notes: CorpusNote[] = []
  for (const path of files) {
    const dynamic = dynamicOf(path)
    if (!dynamic) {
      console.warn(`skipped (no dynamic in the name): ${path}`)
      continue
    }
    const x = readAudio(path)
    // strokes: stretches that peak within 6 dB of the loudest (not blips or a ringing tail)
    const peakOf = ([a, b]: [number, number]) =>
      x.subarray(a, b).reduce((m, v) => Math.max(m, Math.abs(v)), 0)
    const found = segments(x, 0.3, 0.05)
    const top = Math.max(...found.map(peakOf))
    const strokes = found.filter((segment) => peakOf(segment) >= top / 2)
    const first = strokes[0]
    // a one-shot under a second is cut already: its tail is no noise floor
    const snr = x.length < SR ? Infinity : clearance(x)
    if (!first || snr < 18) {
      console.warn(`skipped (the stroke stands only ${snr.toFixed(0)} dB above the noise): ${path}`)
      continue
    }
    const end = strokes[1]?.[0] ?? x.length
    const stroke = take(x, first[0], end, first[0], first[1])
    const midi = parseName(path)?.midi ?? 60
    const file = `${dynamic}-${midi}-${partsOf(path).join('.')}.wav`
    const seconds = writeNote(dir, file, stroke, max)
    notes.push({ midi, dynamic, file, source: `${basename(path)}, stroke 1 of ${strokes.length}` })
    console.log(
      `${basename(path)}: ${strokes.length} strokes, first kept (${seconds.toFixed(2)} s)`,
    )
  }
  writeIndex(instrument, notes)
}

function main(argv: string[]) {
  const [mode, target, ...rest] = argv
  const maxAt = rest.indexOf('--max')
  const max = maxAt < 0 ? 8 : Number(rest.splice(maxAt, 2)[1])
  if (mode === 'notes' && target) splitNotes(target, rest)
  else if (mode === 'corpus' && target) buildCorpus(target, rest, max)
  else if (mode === 'hits' && target) splitHits(target, rest, max)
  else
    throw new Error('usage: split.ts notes <out dir> | corpus <instrument> | hits <instrument> …')
}

if (process.argv[1]?.endsWith('split.ts')) main(process.argv.slice(2))
