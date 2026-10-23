// SPDX-License-Identifier: Apache-2.0
/**
 * Measures a plucked instrument for commuted waveguide synthesis
 * (src/synth/instruments/commuted.ts, docs/spec/music.md, Realism) from its corpus notes:
 *
 * 1. per note, the frequency, starting level and decay rate of each harmonic;
 * 2. per register anchor (every `--step` semitones), a first-order loop filter fitted to
 *    the decay rates of the notes within two semitones (robust least squares);
 * 3. per note, the excitation: the recording inverse-filtered by that string loop (what
 *    is left is the pluck through the body); its log spectrum, levelled, is averaged per
 *    anchor and dynamic into third-octave bands, and over all notes into the body's
 *    finer detail below 1.5 kHz;
 * 4. per anchor, the decay time that scores best against the notes around it.
 *
 *   bun tools/analyze/commuted.ts <instrument> <model name> [--step 3]
 *
 * writes `models/body-<model name>.json` (a PluckedModel).
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  commutedNote,
  loopLoss,
  stringLoop,
  type PluckedModel,
} from '../../src/synth/instruments/commuted'
import { mulberry32 } from '../../src/synth/prng'
import { SR, VELOCITY, corpusAudio, corpusIndex, type CorpusNote } from './audio'
import { fft, hann } from './dsp'
import { distance, soundingSeconds } from './score'

const MODELS = join(import.meta.dirname, '../../models')
/** third-octave band centres of the excitation model, from 50 Hz */
const BANDS = Array.from({ length: 26 }, (_, i) => 50 * 2 ** (i / 3))
/** the body detail: 1/24 octave from 40 Hz up to 1.5 kHz */
const DETAIL = Array.from(
  { length: Math.floor(24 * Math.log2(1500 / 40)) },
  (_, i) => 40 * 2 ** (i / 24),
)
const DYNAMICS = ['pp', 'mf', 'ff'] as const

interface Partial {
  k: number
  f: number
  /** level at the start of the fit, dB */
  db: number
  /** decay rate, nepers per second (null: too short or too quiet to fit) */
  sigma: number | null
  /** seconds the fit spans */
  span: number
}

interface Analysed {
  note: CorpusNote
  x: Float64Array
  f0: number
  floor: number
  partials: Partial[]
}

/** Magnitude spectrum (dB) of `len` Hann-windowed samples from `from`, zero-padded to `size`. */
function spectrumDb(x: Float64Array, from: number, len: number, size: number) {
  const re = new Float64Array(size)
  const im = new Float64Array(size)
  const w = hann(len)
  for (let i = 0; i < len; i++) re[i] = (x[from + i] ?? 0) * w[i]!
  fft(re, im)
  return Float64Array.from(
    { length: size / 2 },
    (_, k) => 10 * Math.log10(re[k]! ** 2 + im[k]! ** 2 + 1e-30),
  )
}

/** The highest bin within `half` bins of `bin`, refined by a parabola. */
function peakNear(db: Float64Array, bin: number, half: number) {
  let best = Math.max(1, Math.round(bin - half))
  for (let k = best; k <= Math.min(db.length - 2, Math.round(bin + half)); k++)
    if (db[k]! > db[best]!) best = k
  const [a, b, c] = [db[best - 1]!, db[best]!, db[best + 1]!]
  const d = a - 2 * b + c
  const shift = d === 0 ? 0 : (0.5 * (a - c)) / d
  return { bin: best + shift, db: b - 0.25 * (a - c) * shift }
}

/** Step 1: the harmonics of one note. */
function analyse(note: CorpusNote, x: Float64Array): Analysed {
  const nominal = 440 * 2 ** ((note.midi - 69) / 12)
  const size = 1 << 17
  const long = spectrumDb(x, 2205, Math.min(x.length - 2205, Math.round(0.8 * SR)), size)
  const hz = (bin: number) => (bin * SR) / size
  let num = 0
  let den = 0
  for (let k = 1; k <= 6; k++) {
    const p = peakNear(long, (k * nominal * size) / SR, (0.03 * k * nominal * size) / SR)
    num += (10 ** (p.db / 20) * hz(p.bin)) / k
    den += 10 ** (p.db / 20)
  }
  const f0 = num / den
  const N = 4096
  const H = 512
  const frames: Float64Array[] = []
  for (let t = 0; t + 1 < (x.length - N) / H; t++) frames.push(spectrumDb(x, t * H, N, N))
  const last = [...frames.at(-1)!.slice(100, 700)].sort((a, b) => a - b)
  const floor = last[last.length >> 1]!
  const partials: Partial[] = []
  for (let k = 1; k <= 40 && k * f0 < 16_000; k++) {
    const f = hz(peakNear(long, (k * f0 * size) / SR, (0.25 * f0 * size) / SR).bin)
    const track = frames.map((s) => peakNear(s, (f * N) / SR, 1.5).db)
    const top = Math.max(...track.slice(0, 20))
    const t0 = Math.max(track.indexOf(top), Math.round((0.06 * SR) / H))
    let t1 = t0
    while (
      t1 + 1 < track.length &&
      track[t1 + 1]! > floor + 10 &&
      track[t1 + 1]! > top - 45 &&
      t1 * H < 3 * SR
    )
      t1++
    if (t1 - t0 < 4) {
      partials.push({ k, f, db: top, sigma: null, span: 0 })
      continue
    }
    let sx = 0
    let sy = 0
    let sxx = 0
    let sxy = 0
    for (let t = t0; t <= t1; t++) {
      const time = (t * H + N / 2) / SR
      sx += time
      sy += track[t]!
      sxx += time * time
      sxy += time * track[t]!
    }
    const n = t1 - t0 + 1
    const slope = (n * sxy - sx * sy) / (n * sxx - sx * sx)
    const db = (sy - slope * sx) / n + (slope * N) / 2 / SR
    partials.push({ k, f, db, sigma: (-slope * Math.LN10) / 20, span: ((t1 - t0) * H) / SR })
  }
  return { note, x, f0, floor, partials }
}

/** Step 2: the loop filter of the register around `midi`: [midi, t60, a, b]. */
function fitLoop(notes: Analysed[], midi: number): number[] {
  const f0 = 440 * 2 ** ((midi - 69) / 12)
  let points: { w: number; y: number; weight: number }[] = []
  for (const n of notes) {
    if (Math.abs(n.note.midi - midi) > 2) continue
    const top = Math.max(...n.partials.map((p) => p.db))
    for (const p of n.partials) {
      if (p.sigma === null || p.span < 0.25 || p.sigma < 0.2 || p.f > 8000) continue
      if (p.db < n.floor + 25 || p.db < top - 40) continue
      const weight = 10 ** ((p.db - top) / 40) * (p.k === 1 ? 3 : 1)
      points.push({ w: (2 * Math.PI * p.f) / SR, y: p.sigma / f0, weight })
    }
  }
  let best = { err: Infinity, a: 0, b: 0, c: 0 }
  // fit, drop the points more than three median deviations off, fit again
  for (let round = 0; round < 2; round++) {
    best = { err: Infinity, a: 0, b: 0, c: 0 }
    for (let a = 0; a < 0.95; a += 0.01)
      for (let b = -0.9; b <= 0.9; b += 0.02) {
        let sw = 0
        let s = 0
        for (const p of points) {
          sw += p.weight
          s += p.weight * (p.y - loopLoss(a, b, p.w))
        }
        const c = Math.max(0, s / sw)
        let err = 0
        for (const p of points) err += p.weight * (p.y - loopLoss(a, b, p.w) - c) ** 2
        if (err / sw < best.err) best = { err: err / sw, a, b, c }
      }
    const off = points.map((p) => Math.abs(p.y - loopLoss(best.a, best.b, p.w) - best.c))
    const median = [...off].sort((x, y) => x - y)[off.length >> 1]!
    points = points.filter((_, i) => off[i]! <= 3 * median)
  }
  const w0 = (2 * Math.PI * f0) / SR
  const t60 = Math.log(1000) / (f0 * (best.c + loopLoss(best.a, best.b, w0)))
  return [midi, round(t60, 2), round(best.a, 2), round(best.b, 2)]
}

const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits

/** `[midi, …]` rows of `table` interpolated at `midi`, held at both ends. */
function interpolate(table: number[][], midi: number) {
  const i = table.findIndex((r) => r[0]! >= midi)
  if (i < 0) return table.at(-1)!.slice(1)
  if (i === 0) return table[0]!.slice(1)
  const t = (midi - table[i - 1]![0]!) / (table[i]![0]! - table[i - 1]![0]!)
  return table[i]!.slice(1).map((v, k) => table[i - 1]![k + 1]! + (v - table[i - 1]![k + 1]!) * t)
}

/** Step 3: the levelled log spectrum (natural log magnitude) of one note's excitation. */
function excitationSpectrum(n: Analysed, loop: number[][], size: number) {
  const [t60, a, b] = interpolate(loop, n.note.midi)
  const s = stringLoop(n.f0, SR, t60!, a!, b!)
  const length = 4096
  const e = new Float64Array(size)
  let prev = 0
  let pole = 0
  let apIn = 0
  let apOut = 0
  for (let i = 0; i < length; i++) {
    const delayed = i >= s.len ? n.x[i - s.len]! : 0
    const zero = (delayed + s.b * prev) / (1 + s.b)
    prev = delayed
    pole = (1 - s.a) * zero + s.a * pole
    const all = s.ap * pole + apIn - s.ap * apOut
    apIn = pole
    apOut = all
    const fade =
      i < length / 2 ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (i - length / 2)) / (length / 2))
    e[i] = (n.x[i]! - s.g * all) * fade
  }
  const im = new Float64Array(size)
  fft(e, im)
  const log = Float64Array.from(
    { length: size / 2 + 1 },
    (_, k) => 0.5 * Math.log(e[k]! ** 2 + im[k]! ** 2 + 1e-20),
  )
  const k0 = Math.round((100 * size) / SR)
  const k1 = Math.round((5000 * size) / SR)
  let mean = 0
  for (let k = k0; k < k1; k++) mean += log[k]! / (k1 - k0)
  return log.map((v) => v - mean)
}

/** Power-average dB of a natural-log magnitude spectrum over [f·2^−w, f·2^w]. */
function bandDb(log: Float64Array, size: number, f: number, w: number) {
  const k0 = Math.max(1, Math.round((f * 2 ** -w * size) / SR))
  const k1 = Math.max(k0, Math.round((f * 2 ** w * size) / SR))
  let s = 0
  for (let k = k0; k <= k1; k++) s += Math.exp(2 * log[k]!)
  return 10 * Math.log10(s / (k1 - k0 + 1))
}

/** Linear interpolation in log frequency of third-octave band values. */
function smooth(values: number[], f: number) {
  const x = Math.max(0, Math.min(values.length - 1, 3 * Math.log2(f / 50)))
  const i = Math.min(values.length - 2, Math.floor(x))
  return values[i]! + (values[i + 1]! - values[i]!) * (x - i)
}

/** Step 4: the anchor's decay scaled by whichever factor scores best near it. */
function refine(model: PluckedModel, notes: Analysed[], i: number) {
  const midi = model.loop[i]![0]!
  const near = notes.filter((n) => Math.abs(n.note.midi - midi) <= 1.5)
  const score = (scale: number) => {
    const loop = model.loop.map((r, j) => (j === i ? [r[0]!, r[1]! * scale, r[2]!, r[3]!] : r))
    let sum = 0
    for (const n of near) {
      const hold = Math.max(0.1, soundingSeconds(n.x) - 0.1)
      const f = 440 * 2 ** ((n.note.midi - 69) / 12)
      const input = {
        f,
        midi: n.note.midi,
        hold,
        vel: VELOCITY[n.note.dynamic],
        p: {},
        sr: SR,
        n: Math.ceil((hold + 0.3) * SR),
        rng: mulberry32(1),
      }
      const render = commutedNote(
        input,
        { ...model, loop },
        {
          decay: 1,
          brightness: 0,
          position: 0,
          tilt: 0,
          treble: 1,
          release: 0.15,
          level: 0.75,
        },
      )
      sum += distance(render, n.x).envelope
    }
    return sum
  }
  const scales = [0.6, 0.8, 1, 1.25, 1.6]
  const scores = scales.map(score)
  const best = scales[scores.indexOf(Math.min(...scores))]!
  model.loop[i]![1] = round(model.loop[i]![1]! * best, 2)
  console.log(`MIDI ${midi}: decay × ${best}`)
}

function main(argv: string[]) {
  const [instrument, name] = argv
  if (!instrument || !name)
    throw new Error('usage: commuted.ts <instrument> <model name> [--step 3]')
  const stepAt = argv.indexOf('--step')
  const step = stepAt < 0 ? 3 : Number(argv[stepAt + 1])
  const notes = corpusIndex(instrument).map((note) => analyse(note, corpusAudio(instrument, note)))
  const pitches = notes.map((n) => n.note.midi)
  const low = Math.min(...pitches)
  const loop: number[][] = []
  for (let midi = low; midi <= Math.max(...pitches); midi += step) loop.push(fitLoop(notes, midi))
  const size = 16_384
  const spectra = notes.map((n) => excitationSpectrum(n, loop, size))
  const mean = (list: Float64Array[]) =>
    Float64Array.from(list[0]!, (_, k) => list.reduce((s, l) => s + l[k]!, 0) / list.length)
  const all = mean(spectra)
  const bands = loop.map(([midi]) =>
    DYNAMICS.map((dynamic) => {
      const group = spectra.filter(
        (_, i) =>
          notes[i]!.note.dynamic === dynamic && Math.abs(notes[i]!.note.midi - midi!) <= 1.5,
      )
      const log = mean(group.length ? group : spectra)
      return BANDS.map((f) => Math.round(bandDb(log, size, f, 1 / 6)))
    }),
  )
  const allBands = BANDS.map((f) => bandDb(all, size, f, 1 / 6))
  const detail = DETAIL.map((f) => Math.round(bandDb(all, size, f, 1 / 48) - smooth(allBands, f)))
  const model: PluckedModel = { anchors: loop.map((r) => r[0]!), bands, detail, loop }
  for (let i = 0; i < loop.length; i++) refine(model, notes, i)
  const path = join(MODELS, `body-${name}.json`)
  writeFileSync(path, JSON.stringify(model) + '\n')
  console.log(`${path}: ${loop.length} registers`)
}

if (process.argv[1]?.endsWith('commuted.ts')) main(process.argv.slice(2))
