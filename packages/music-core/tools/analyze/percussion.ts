// SPDX-License-Identifier: Apache-2.0
/**
 * Fits modal level envelopes and the residual band spectrum (never waveforms).
 * bun tools/analyze/percussion.ts [timpani|steelpan|corpus]
 * Steelpan source files must first be downloaded outside the repository.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  percussionMode,
  type PercussionModel,
  type PercussionNote,
} from '../../src/synth/instruments/percussion-modal'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { bandpass } from '../../src/synth/instruments/bands'
import {
  SR,
  CORPUS,
  corpusAudio,
  corpusIndex,
  readAudio,
  writeWav,
  onset,
  VELOCITY,
  type CorpusNote,
  SAMPLES,
} from './audio'
import { longSpectrum, demodulate, amplitudeDb, sampleGrid, subtract } from './spectral-partials'

const ROOT = join(SAMPLES, 'free/steelpan')
const TIMES = [0, 0.002, 0.005, 0.01, 0.02, 0.04, 0.08, 0.16, 0.32, 0.64, 1, 1.6, 2.56, 4, 6, 8]
const NOISE_TIMES = [0, 0.002, 0.005, 0.01, 0.02, 0.04, 0.08, 0.16, 0.32, 0.64, 1.28, 2.56, 4, 8]
const BANDS = Array.from({ length: 18 }, (_, k) => Math.round(50 * 2 ** (k / 2)))
const Q = 1.85
const round = (v: number) => Math.round(v * 2) / 2
const rms = (x: Float64Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length)

function corpus() {
  const selected: [number, 'pp' | 'mf' | 'ff', string][] = JSON.parse(
    readFileSync(join(ROOT, 'selected.json'), 'utf8'),
  )
  const dir = join(CORPUS, 'steelpan')
  mkdirSync(dir, { recursive: true })
  const notes: CorpusNote[] = []
  for (const [midi, dynamic, file] of selected) {
    let x = readAudio(file)
    for (let pass = 0; pass < 2; pass++) biquad(x, 'highpass', 40, Math.SQRT1_2, SR)
    x = x.slice(onset(x), onset(x) + 6 * SR)
    const name = `${dynamic}-${midi}.wav`
    writeWav(join(dir, name), x)
    notes.push({ midi, dynamic, file: name, source: file })
  }
  writeFileSync(join(dir, 'index.json'), JSON.stringify(notes, null, 2) + '\n')
  console.log(`steelpan: ${notes.length} corpus notes`)
}

/** Peaks in a long spectrum with quadratic interpolation. */
function peaks(x: Float64Array) {
  const size = 1 << 16
  const db = longSpectrum(
    x,
    Math.round(0.02 * SR),
    Math.min(x.length - Math.round(0.02 * SR), SR * 0.6),
    size,
  )
  const found: { f: number; db: number }[] = []
  for (let k = 2; (k * SR) / size < 12000; k++) {
    if (db[k]! <= db[k - 1]! || db[k]! <= db[k + 1]!) continue
    const a = db[k - 1]!,
      b = db[k]!,
      c = db[k + 1]!
    const delta = (0.5 * (a - c)) / (a - 2 * b + c)
    found.push({ f: ((k + delta) * SR) / size, db: b - 0.25 * (a - c) * delta })
  }
  return found
}

/** Demodulated amplitude, lowpassed by a Hann window, with a tail decay fit. */
function levels(x: Float64Array, hz: number, spacing: number) {
  const z = demodulate(x, hz, spacing, SR)
  const db = amplitudeDb(z, 0, SR)
  const measured = sampleGrid(
    db,
    TIMES.map((t) => t * 1000),
    1500 / spacing,
  )
  let last = 0
  TIMES.forEach((t, i) => {
    if (t * 1000 < db.length - 10) last = i
  })
  const good = TIMES.flatMap((t, i) =>
    i <= last && t >= 0.08 ? [{ t, v: measured[i]! }] : [],
  ).slice(-4)
  const mt = good.reduce((s, p) => s + p.t, 0) / good.length
  const mv = good.reduce((s, p) => s + p.v, 0) / good.length
  const slope = Math.min(
    -8,
    good.reduce((s, p) => s + (p.t - mt) * (p.v - mv), 0) /
      (good.reduce((s, p) => s + (p.t - mt) ** 2, 0) || 1),
  )
  return {
    z,
    levels: TIMES.map((t, i) =>
      t <= 0.005
        ? -100
        : round(
            Math.max(-100, i <= last ? measured[i]! : measured[last]! + slope * (t - TIMES[last]!)),
          ),
    ),
  }
}

/** Short contact-sensitive projections fit the centre-struck timpani better than a smoothed residual. */
function contactLevels(x: Float64Array, hz: number) {
  const values = TIMES.map((t) => {
    const half = Math.max(0.012, Math.min(0.04, 3 / hz))
    const start = Math.round((Math.max(half, t) - half) * SR)
    const count = Math.round(2 * half * SR)
    if (start + count > x.length) return NaN
    let re = 0,
      im = 0,
      weight = 0
    for (let j = 0; j < count; j++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * j) / (count - 1))
      const phase = (2 * Math.PI * hz * (start + j)) / SR
      const y = x[start + j]! * w
      re += y * Math.cos(phase)
      im += y * Math.sin(phase)
      weight += w
    }
    return 20 * Math.log10((2 * Math.hypot(re, im)) / weight + 1e-12)
  })
  const top = Math.max(...values.filter(Number.isFinite))
  const good = values
    .flatMap((v, i) =>
      Number.isFinite(v) && TIMES[i]! >= 0.08 && v > top - 35 ? [{ t: TIMES[i]!, v }] : [],
    )
    .slice(-4)
  const mt = good.reduce((s, p) => s + p.t, 0) / good.length
  const mv = good.reduce((s, p) => s + p.v, 0) / good.length
  const slope = Math.min(
    -8,
    good.reduce((s, p) => s + (p.t - mt) * (p.v - mv), 0) /
      (good.reduce((s, p) => s + (p.t - mt) ** 2, 0) || 1),
  )
  let last = 0
  values.forEach((v, i) => {
    if (Number.isFinite(v)) last = i
  })
  return values.map((v, i) =>
    round(
      Math.max(-100, Number.isFinite(v) ? v : values[last]! + slope * (TIMES[i]! - TIMES[last]!)),
    ),
  )
}

/** Diffuse levels after subtracting the power of fitted sines in each filter band. */
function noise(x: Float64Array, modal?: Float64Array) {
  const table = BANDS.map((hz) => {
    const a = x.slice(),
      tonal = modal?.slice(),
      source = new Float64Array(SR)
    let seed = 7
    for (let i = 0; i < source.length; i++) {
      seed ^= seed << 13
      seed ^= seed >>> 17
      seed ^= seed << 5
      source[i] = (2 * (seed >>> 0)) / 4294967296 - 1
    }
    bandpass(a, hz, Q, SR)
    if (tonal) bandpass(tonal, hz, Q, SR)
    bandpass(source, hz, Q, SR)
    const calibration = rms(source.subarray(SR / 4)) ** 2
    return NOISE_TIMES.map((t) => {
      const half = Math.max(0.003, 0.18 * t)
      const from = Math.max(0, Math.round((t - half) * SR)),
        to = Math.min(x.length, Math.round((t + half) * SR))
      if (to <= from) return -100
      let power = 0,
        modePower = 0
      for (let i = from; i < to; i++) {
        power += a[i]! ** 2
        modePower += (tonal?.[i] ?? 0) ** 2
      }
      if (tonal) power = Math.max(power * 0.02, power - modePower)
      return round(Math.max(-100, 10 * Math.log10(power / (to - from) / calibration + 1e-20)))
    })
  })
  const count = Math.min(x.length, SR / 2)
  const power = rms(x.subarray(0, count)) ** 2
  const modePower = modal ? rms(modal.subarray(0, count)) ** 2 : 0
  return { table, level: Math.sqrt(modal ? Math.max(power * 0.02, power - modePower) : power) }
}

function analyse(instrument: string) {
  const all = corpusIndex(instrument)
  const selected = all
  const notes: PercussionNote[] = []
  for (const note of selected) {
    const x = corpusAudio(instrument, note)
    for (let pass = 0; pass < 2; pass++) biquad(x, 'highpass', 40, Math.SQRT1_2, SR)
    const gain = 0.1 / rms(x.subarray(0, Math.min(x.length, SR / 2)))
    for (let i = 0; i < x.length; i++) x[i] = x[i]! * gain
    const f = mtof(note.midi)
    const found = peaks(x)
    const near = (hz: number, width: number) =>
      found.filter((p) => Math.abs(p.f - hz) < width).sort((a, b) => b.db - a.db)[0]?.f ?? hz
    let targets: number[], tuned: number[]
    if (instrument === 'timpani') {
      targets = [138, 215, 273, 331, 390, 102, 292, 453, 561, 699, 871]
      tuned = [1, 1.5, 1.98, 2.44, 2.94, ...targets.slice(5).map((hz) => near(hz, 8) / f)]
    } else {
      const fundamental = near(f, f * 0.04)
      targets = [1, 2, 3, 4, 5, 6, 7, 8].map((k) => near(k * fundamental, fundamental * 0.2))
      tuned = targets.map((_, k) => k + 1)
    }
    const frequencies = targets.map((hz) => near(hz, instrument === 'timpani' ? 8 : 3))
    const residualAudio = x.slice()
    const modes = frequencies.map((hz, i) => {
      const spacing = Math.min(
        150,
        ...frequencies.filter((_, j) => j !== i).map((other) => Math.abs(other - hz)),
      )
      if (instrument === 'timpani')
        return [Math.round(tuned[i]! * 10000) / 10000, ...contactLevels(x, hz)]
      const measured = levels(x, hz, Math.max(8, spacing))
      subtract(residualAudio, measured.z, hz, SR)
      return [
        Math.round(tuned[i]! * 10000) / 10000,
        ...measured.levels.map((db) =>
          i === 2 ? Math.min(27.5, db + 4) : i === 1 ? Math.min(27.5, db + 1) : db,
        ),
      ]
    })
    let residual
    if (instrument === 'timpani') {
      const modal = new Float64Array(x.length)
      for (const mode of modes) percussionMode(modal, mode[0]! * f, SR, TIMES, mode.slice(1))
      residual = noise(x, modal)
    } else {
      // Demodulation has a symmetric impulse response; it cannot create pre-strike noise.
      for (let i = 0; i < Math.min(x.length, 0.02 * SR); i++) residualAudio[i] = x[i]!
      residual = noise(residualAudio)
    }
    notes.push({
      midi: note.midi,
      velocity: VELOCITY[note.dynamic],
      modes,
      noise: residual.table,
      noiseRms: Math.round(residual.level * 10000) / 10000,
    })
    console.log(`${instrument} ${note.dynamic} ${note.midi}: ${modes.length} modes`)
  }
  // Several examples of one pitch/dynamic describe one average instrument, not a sample switch.
  const keys = [...new Set(notes.map((n) => `${n.midi}:${n.velocity}`))]
  const averaged = keys.map((key) => {
    const list = notes.filter((n) => `${n.midi}:${n.velocity}` === key)
    const first = list[0]!
    const average = (get: (n: PercussionNote) => number) =>
      list.reduce((s, n) => s + get(n), 0) / list.length
    return {
      ...first,
      modes: first.modes.map((r, m) =>
        r.map((_, k) =>
          k === 0 ? average((n) => n.modes[m]![k]!) : round(average((n) => n.modes[m]![k]!)),
        ),
      ),
      noise: first.noise.map((r, b) => r.map((_, k) => round(average((n) => n.noise[b]![k]!)))),
      noiseRms: Math.round(average((n) => n.noiseRms) * 10000) / 10000,
    }
  })
  const model: PercussionModel = {
    times: TIMES,
    noiseTimes: NOISE_TIMES,
    bands: BANDS,
    q: Q,
    notes: averaged,
  }
  const path = join(import.meta.dirname, `../../models/modal-${instrument}.json`)
  const pack = (levels: number[]) =>
    Buffer.from(
      levels.map((v) => Math.round(2 * (Math.max(-100, Math.min(27.5, v)) + 100))),
    ).toString('base64')
  const stored = {
    ...model,
    notes: model.notes.map((note) => ({
      ...note,
      modes: note.modes.map((mode) => Math.round(mode[0]! * 10000) / 10000),
      levels: pack(note.modes.flatMap((mode) => mode.slice(1))),
      noise: pack(note.noise.flat()),
    })),
  }
  const data = JSON.stringify(stored) + '\n'
  if (data.length > 50_000) throw new Error(`${instrument} model exceeds 50 KB: ${data.length}`)
  writeFileSync(path, data)
  console.log(`${path}: ${data.length} bytes`)
}

const instrument = process.argv[2]
if (instrument === 'corpus') corpus()
else if (instrument === 'timpani' || instrument === 'steelpan') analyse(instrument)
else throw new Error('usage: percussion.ts timpani|steelpan|corpus')
