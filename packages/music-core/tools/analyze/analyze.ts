// SPDX-License-Identifier: Apache-2.0
/**
 * Builds a spectral model (docs/spec/music.md, Realism) from a corpus instrument
 * (tools/analyze/audio.ts): per analysed note and dynamic, the partials (fundamental and
 * inharmonicity fitted to long-FFT peaks; each partial's level on a log-spaced time grid by
 * demodulation, along the tracked pitch when it has vibrato; its tuning deviation and
 * beating), the vibrato, the sustain and release of a held instrument, and the noise
 * residual (recording minus partials) as band levels. Levels are normalised so each note's
 * first half second has the same RMS at unit velocity.
 *
 *   bun tools/analyze/analyze.ts <instrument> [--model name] [--kind decaying|sustained]
 *     [--every 3] [--notes 21,24] [--out models/<name>.bin]
 *
 * `--every n` keeps the corpus notes whose pitch is a multiple of n semitones above the
 * lowest, and the highest; `--kind sustained` is for bowed and wind instruments (the note holds while the
 * key is down and has a recorded release).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import {
  GRID_MS,
  RELEASE_MS,
  SILENT_DB,
  bandCentres,
  encodeModel,
  decodeModel,
  notePeak,
  type SpectralModel,
  type SpectralNote,
  type SpectralPartial,
} from '../../src/synth/spectral/format'
import { NOISE_SIZE, bandWeights } from '../../src/synth/spectral/noise'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { SR, VELOCITY, corpusIndex, type CorpusNote } from './audio'
import { noiseBands } from './spectral-noise'
import { spectralAudio } from './spectral-audio'
import {
  amplitudeDb,
  demodulate,
  fitPartials,
  integratePhase,
  interpolateGrid,
  longSpectrum,
  modulation,
  pitchTrack,
  sampleGrid,
  subtract,
} from './spectral-partials'

/** Each note's RMS over its first half second at unit velocity. */
export const TARGET_RMS = 0.1
/** How far a held note may rise over that level later on: a slurred note enters at the held level. */
const SWELL_DB = 4
/** Partials that never come within this many dB of the note's loudest partial are dropped. */
const KEEP_DB = 55
const BANDS = bandCentres()
const MAX_HZ = 18_000
/** Hz: the widest lowpass a partial's demodulation uses. */
const MAX_BANDWIDTH = 150
/** cents: how far a held note's peak may lie from its harmonic and still count as one */
const HARMONIC_CENTS = 30

export interface AnalyseOptions {
  kind: 'decaying' | 'sustained'
  /** An externally tracked harmonic series, for expressive held notes with wide slides. */
  harmonic?: { fundamental: number; ratios: Float64Array }
  grid?: number[]
  /** Preserve the hammer's partial phases instead of starting them at random. */
  phases?: boolean
  keepDb?: number
  base?: SpectralModel
  bHint?: number
  cache?: string
}

/**
 * The first sample of the attack: where the 1 ms level first rises by 10 dB within 5 ms to
 * within 25 dB of its peak (a hiss floor close to a quiet note does not count), or for a
 * swell first comes within 25 dB of it, then back to where that rise began.
 */
export function attackStart(x: Float64Array): number {
  const w = Math.round(SR / 1000)
  const db: number[] = []
  for (let i = 0; i + w <= x.length; i += w) {
    let s = 0
    for (let j = i; j < i + w; j++) s += x[j]! * x[j]!
    db.push(10 * Math.log10(s / w + 1e-20))
  }
  const top = Math.max(...db)
  // a struck or plucked note rises fast; a bowed or blown one may swell for a while, and
  // then its first stretch within 25 dB of the peak starts it
  const near = db.findIndex((v) => v > top - 25)
  const rise = db.findIndex((v, i) => i >= 5 && v > top - 25 && v - db[i - 5]! > 10)
  let t = rise >= 0 && rise <= near + 50 ? rise : near
  for (let back = 0; back < 50 && t > 0 && db[t - 1]! < db[t]! - 0.5; back++) t--
  return Math.max(0, t * w)
}

/**
 * Forward and backward second-order Butterworth highpass at `hz`: fourth order, no phase.
 * The start is extended by its point reflection, or an offset or rumble that the file opens
 * with would become a click there, which attackStart takes for the note.
 */
function highpass(x: Float64Array, hz: number): Float64Array {
  const lead = Math.min(x.length - 1, Math.round((3 * SR) / hz))
  const y = new Float64Array(lead + x.length)
  for (let i = 0; i < lead; i++) y[i] = 2 * x[0]! - x[lead - i]!
  y.set(x, lead)
  biquad(y, 'highpass', hz, Math.SQRT1_2, SR)
  y.reverse()
  biquad(y, 'highpass', hz, Math.SQRT1_2, SR)
  return y.reverse().slice(lead)
}

/** The recording without the digital silence (80 dB under its peak) some of them open with. */
function withoutLeadingSilence(x: Float64Array): Float64Array {
  const peak = x.reduce((m, v) => Math.max(m, Math.abs(v)), 0)
  return x.subarray(
    Math.max(
      0,
      x.findIndex((v) => Math.abs(v) > peak * 1e-4),
    ),
  )
}

/** Where the window of `length` samples from `start` on holds the most energy. */
function loudestStretch(x: Float64Array, start: number, length: number): number {
  const hop = Math.round(0.05 * SR)
  let best = start
  let bestEnergy = -1
  for (let at = start; at + length <= x.length; at += hop) {
    let e = 0
    for (let i = at; i < at + length; i += 4) e += x[i]! * x[i]!
    if (e > bestEnergy) {
      bestEnergy = e
      best = at
    }
  }
  return best
}

const powerMean = (db: Float64Array, from: number, to: number) => {
  const a = Math.max(0, Math.floor(from))
  const b = Math.min(db.length, Math.ceil(to))
  let s = 0
  for (let i = a; i < b; i++) s += 10 ** (db[i]! / 10)
  return b > a ? 10 * Math.log10(s / (b - a) + 1e-30) : -200
}

/** Grid points past the recording continue the trend of its last two seconds (never up). */
function extendPastEnd(env: Float64Array, grid: number[], db: Float64Array) {
  const end = db.length
  if (end < 2500) return
  const late = powerMean(db, end - 1000, end)
  const slope = Math.min(0, (late - powerMean(db, end - 2000, end - 1000)) / 1000)
  grid.forEach((t, j) => {
    if (t > end - 500) env[j] = late + slope * (t - (end - 500))
  })
}

/** One corpus note as a model note. */
export function analyseNote(
  recording: Float64Array,
  midi: number,
  velocity: number,
  options: AnalyseOptions,
): SpectralNote {
  const grid = options.grid ?? GRID_MS
  // subsonic drift (some recordings carry more of it than of the note) would leak into the
  // lowest noise band and skew the level: a zero-phase highpass below the fundamental
  const x = highpass(withoutLeadingSilence(recording), Math.min(20, 0.6 * mtof(midi)))
  const start = attackStart(x)
  let sum = 0
  const half = Math.min(x.length, start + SR / 2)
  for (let i = start; i < half; i++) sum += x[i]! * x[i]!
  const gainDb = 20 * Math.log10(TARGET_RMS / Math.sqrt(sum / Math.max(1, half - start) + 1e-30))
  const sustained = options.kind === 'sustained'

  // partials from the long spectrum after the attack, or for a held note from its loudest
  // stretch (a slow bow swell or a previous note's tail can open the recording)
  const length = Math.min(x.length - start, Math.round(1.5 * SR))
  const from = sustained
    ? loudestStretch(x, start, length)
    : Math.min(start + Math.round(0.01 * SR), x.length - length)
  let size = 1 << 16
  while (size < 2 * length && size < 1 << 18) size <<= 1
  const spectrum = longSpectrum(x, from, length, size)
  const nominal = mtof(midi)
  const fit = options.harmonic
    ? {
        f0: options.harmonic.fundamental,
        b: 0,
        peaks: Array.from(
          { length: Math.min(255, Math.floor(MAX_HZ / options.harmonic.fundamental)) },
          (_, i) => ({ k: i + 1, hz: (i + 1) * options.harmonic!.fundamental, db: 0 }),
        ),
      }
    : fitPartials(spectrum, SR / size, nominal, MAX_HZ, 255, 10, options.bHint)
  const { f0 } = fit
  // a bowed or blown note's partials are locked to exact harmonics: B is 0, and a peak far
  // from its harmonic is noise, not a partial
  const b = sustained ? 0 : fit.b
  const peaks = sustained
    ? fit.peaks.filter((p) => Math.abs(1200 * Math.log2(p.hz / (p.k * f0))) <= HARMONIC_CENTS)
    : fit.peaks

  // vibrato: the pitch track of the strongest partial below 2 kHz
  let phase = options.harmonic ? integratePhase(options.harmonic.ratios, SR) : undefined
  let vibratoHz = 0
  let vibratoCents = 0
  if (sustained && peaks.length && !options.harmonic) {
    const strongest = peaks.filter((p) => p.hz < 2000).sort((a, c) => c.db - a.db)[0] ?? peaks[0]!
    const ratio = pitchTrack(x, strongest.hz, f0, SR)
    const cents = Float64Array.from(
      { length: Math.floor((x.length - start) / (SR / 1000)) },
      (_, j) => 1200 * Math.log2(ratio[Math.round(start + (j * SR) / 1000)]!),
    )
    const v = modulation(cents, 300, cents.length - 300, 3, 9, 0.1)
    if (v.amplitude >= 3) {
      vibratoHz = v.hz
      vibratoCents = v.amplitude
      phase = integratePhase(ratio, SR)
    }
  }

  // each partial's level per ms, and the residual without them: the lowpass rejects the
  // neighbouring partials, but no wider than MAX_BANDWIDTH, or a treble partial would take
  // the noise around it along
  const spacing = Math.min(f0, MAX_BANDWIDTH)
  const residual = Float64Array.from(x)
  const measured: { k: number; hz: number; db: Float64Array; phase: number }[] = []
  for (const peak of peaks) {
    const z = demodulate(x, peak.hz, spacing, SR, phase)
    subtract(residual, z, peak.hz, SR, phase)
    const phaseAt = Math.min(x.length - 1, start + Math.round(SR / spacing))
    measured.push({
      k: peak.k,
      hz: peak.hz,
      db: amplitudeDb(z, start, SR).map((v) => v + gainDb),
      phase:
        Math.atan2(z.im[phaseAt]!, z.re[phaseAt]!) +
        (2 * Math.PI * peak.hz * start) / SR +
        Math.PI / 2,
    })
  }
  // the demodulation's lowpass (three boxes of 1 / spacing) smears this many ms
  const resolution = (1.5 * 1000) / spacing

  // a held note: where the release begins (the total level falls 6 dB below its steady state)
  let releaseAt = Infinity
  let sustain = -1
  if (sustained && measured.length) {
    const total = new Float64Array(measured[0]!.db.length)
    for (const m of measured)
      for (let t = 0; t < total.length; t++) total[t] = total[t]! + 10 ** (m.db[t]! / 10)
    const totalDb = Float64Array.from(total, (p) => 10 * Math.log10(p + 1e-30))
    const steady = powerMean(totalDb, total.length * 0.2, total.length * 0.6)
    let last = 0
    for (let t = 0; t < totalDb.length; t++)
      if (powerMean(totalDb, t - 25, t + 25) >= steady - 6) last = t
    releaseAt = last
    sustain = 0
    for (let j = 0; j < grid.length; j++) if (grid[j]! <= releaseAt - 50) sustain = j
  }

  const partials: SpectralPartial[] = measured.map(({ k, hz, db, phase }) => {
    const env = sampleGrid(db, grid, resolution)
    extendPastEnd(env, grid, db)
    let release: Float64Array | undefined
    if (sustained) {
      // the sustain point holds the mean level up to the release; later points are unused
      env[sustain] = powerMean(db, grid[sustain]!, releaseAt - 50)
      for (let j = sustain + 1; j < grid.length; j++) env[j] = SILENT_DB
      const at = powerMean(db, releaseAt - 5, releaseAt + 5)
      release = Float64Array.from(
        RELEASE_MS,
        (t) => powerMean(db, releaseAt + t - 5, releaseAt + t + 5) - at,
      )
    }
    // beating: the slow level modulation left after the grid envelope, while audible
    const smooth = interpolateGrid(env, grid, db.length)
    const loud = Math.max(...env)
    let end = 100
    for (let t = 100; t < Math.min(db.length, sustained ? releaseAt : Infinity); t++)
      if (db[t]! > loud - 45) end = t
    const residualDb = Float64Array.from(db, (v, t) => v - smooth[t]!)
    const beat = sustained
      ? { hz: 0, amplitude: 0, phase: 0 }
      : modulation(residualDb, 100, end, 0.3, 12)
    const strong = beat.amplitude >= 0.5
    return {
      k,
      cents: sustained ? 0 : 1200 * Math.log2(hz / (k * f0 * Math.sqrt(1 + b * k * k))),
      env,
      release,
      beatHz: strong ? beat.hz : 0,
      beatDb: strong ? Math.min(25, beat.amplitude) : 0,
      beatPhase: strong ? beat.phase : 0,
      ...(options.phases ? { phase } : {}),
    }
  })
  const first = peaks.find((p) => p.k === 1)
  const note: SpectralNote = {
    midi,
    velocity,
    tuning: 1200 * Math.log2((first?.hz ?? f0 * Math.sqrt(1 + b)) / nominal),
    b,
    sustain,
    vibratoHz,
    vibratoCents,
    partials,
    noise: [],
  }
  const top = notePeak(note)
  note.partials = partials.filter((p) => Math.max(...p.env) >= top - (options.keepDb ?? KEEP_DB))
  const noise = noiseBands(residual, start, SR, BANDS)
  // a held note cut out of a run opens in mid-sound: within the lowpass's reach of that cut the
  // partials are measured wrong and what is left of them would count as noise (a struck or
  // plucked recording that opens loud opens at its attack, whose noise is real)
  const opening = x.subarray(0, Math.round(0.005 * SR))
  const openingRms = Math.sqrt(opening.reduce((s, v) => s + v * v, 0) / opening.length)
  const cut = sustained && 20 * Math.log10(openingRms / TARGET_RMS + 1e-30) + gainDb > -25
  const clean = cut ? Math.ceil(resolution + noise.resolution - (start * 1000) / SR) : 0
  note.noise = noise.db.map((db) => {
    const resolution = noise.resolution
    if (clean > 0 && clean < db.length) db.fill(db[clean]!, 0, clean)
    const env = sampleGrid(db, grid, resolution)
    extendPastEnd(env, grid, db)
    for (let j = 0; j < env.length; j++) env[j] = env[j]! + gainDb
    if (sustained) {
      env[sustain] = powerMean(db, grid[sustain]!, releaseAt - 50) + gainDb
      for (let j = sustain + 1; j < grid.length; j++) env[j] = SILENT_DB
    }
    return env
  })
  if (sustained) limitSwell(note, grid)
  return note
}

/** Lowers a held note, timbre kept, where it rises more than SWELL_DB over its first half second. */
export function limitSwell(note: SpectralNote, grid: number[]) {
  const widths = bandWeights(BANDS, NOISE_SIZE, SR).map(
    (w) => w.reduce((sum, v) => sum + v, 0) / (NOISE_SIZE / 2),
  )
  const top = 20 * Math.log10(TARGET_RMS) + SWELL_DB
  const envelopes = [...note.partials.map((p) => p.env), ...note.noise]
  for (let j = 0; j <= note.sustain; j++) {
    if (grid[j]! < 500 && j < note.sustain) continue
    let power = 0
    for (const { env } of note.partials) power += 10 ** (env[j]! / 10) / 2
    for (const [b, env] of note.noise.entries()) power += 10 ** (env[j]! / 10) * widths[b]!
    const over = 10 * Math.log10(power) - top
    if (over > 0)
      for (const env of envelopes)
        if (env[j]! > SILENT_DB) env[j] = Math.max(SILENT_DB, env[j]! - over)
  }
}

/** A model from corpus notes. */
export function analyse(
  instrument: string,
  notes: CorpusNote[],
  options: AnalyseOptions,
  log = (_line: string) => {},
): SpectralModel {
  const grid = options.grid ?? GRID_MS
  const model: SpectralModel = {
    kind: options.kind,
    grid,
    releaseGrid: options.kind === 'sustained' ? RELEASE_MS : [],
    bands: BANDS,
    notes: [],
  }
  for (const c of notes) {
    const began = performance.now()
    const cache = options.cache ? join(options.cache, `${c.dynamic}-${c.midi}.bin`) : undefined
    const previous =
      options.base?.notes.find(
        (note) => note.midi === c.midi && note.velocity === VELOCITY[c.dynamic],
      ) ?? (cache && existsSync(cache) ? decodeModel(readFileSync(cache)).notes[0] : undefined)
    const neighbours = options.base?.notes
      .filter((note) => note.velocity === VELOCITY[c.dynamic])
      .sort((a, b) => a.midi - b.midi)
    const upper = neighbours?.find((note) => note.midi >= c.midi) ?? neighbours?.at(-1)
    const lower = neighbours?.filter((note) => note.midi <= c.midi).at(-1) ?? neighbours?.[0]
    const mix =
      lower && upper && lower.midi !== upper.midi
        ? (c.midi - lower.midi) / (upper.midi - lower.midi)
        : 0
    const bHint =
      lower && upper
        ? Math.exp(
            Math.log(Math.max(1e-7, lower.b)) * (1 - mix) + Math.log(Math.max(1e-7, upper.b)) * mix,
          )
        : undefined
    const note =
      previous ??
      analyseNote(spectralAudio(instrument, c), c.midi, VELOCITY[c.dynamic], { ...options, bHint })
    if (cache && !previous) {
      mkdirSync(dirname(cache), { recursive: true })
      writeFileSync(cache, encodeModel({ ...model, notes: [note] }))
    }
    model.notes.push(note)
    log(
      `${c.dynamic} ${c.midi}: B ${note.b.toExponential(2)}, ${note.partials.length} partials` +
        (note.vibratoCents
          ? `, vibrato ${note.vibratoHz.toFixed(1)} Hz ±${note.vibratoCents.toFixed(0)} cents`
          : '') +
        (previous ? ' (reused)' : ` (${Math.round(performance.now() - began)} ms)`),
    )
  }
  return model
}

function main(argv: string[]) {
  const [instrument] = argv
  if (!instrument) throw new Error('usage: analyze.ts <instrument> [options]')
  const option = (name: string) => {
    const i = argv.indexOf(`--${name}`)
    return i < 0 ? undefined : argv[i + 1]
  }
  const name = option('model') ?? instrument
  const kind = option('kind') === 'sustained' ? 'sustained' : 'decaying'
  const every = Number(option('every') ?? 1)
  const only = option('notes')?.split(',').map(Number)
  const all = corpusIndex(instrument)
  const lowest = Math.min(...all.map((n) => n.midi))
  const highest = Math.max(...all.map((n) => n.midi))
  const notes = all
    .filter((n) =>
      only ? only.includes(n.midi) : (n.midi - lowest) % every === 0 || n.midi === highest,
    )
    .sort((a, b) => a.midi - b.midi || VELOCITY[a.dynamic] - VELOCITY[b.dynamic])
  const base = option('base')
  const model = analyse(
    instrument,
    notes,
    {
      kind,
      phases: argv.includes('--phases'),
      keepDb: Number(option('keep-db') ?? KEEP_DB),
      cache: option('cache'),
      ...(base ? { base: decodeModel(readFileSync(base)) } : {}),
    },
    console.log,
  )
  const bytes = encodeModel(model)
  const out = option('out') ?? join(import.meta.dirname, '../../models', `${name}.bin`)
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, bytes)
  console.log(`${out}: ${model.notes.length} notes, ${(bytes.length / 1024).toFixed(1)} KB`)
}

if (process.argv[1]?.endsWith('analyze.ts')) main(process.argv.slice(2))
