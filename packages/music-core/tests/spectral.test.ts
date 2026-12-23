// SPDX-License-Identifier: Apache-2.0
/** The spectral model format, its loader and the analysis (docs/spec/music.md, Realism). */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { newScore } from '../src'
import { SPECTRAL } from '../src/synth/instruments/spectral'
import { DATA_DIR } from '../src/synth/data-disk'
import { dataFilesFor, isDataLoaded, loadDataFor, setDataSource } from '../src/synth/load-data'
import {
  GRID_MS,
  ModelFormatError,
  bandCentres,
  decodeModel,
  encodeModel,
  type SpectralModel,
} from '../src/synth/spectral/format'
import { mulberry32 } from '../src/synth/prng'
import { analyseNote } from '../tools/analyze/analyze'

const SR = 44_100

function sampleModel(): SpectralModel {
  const grid = GRID_MS
  const env = (top: number, slope: number) =>
    Float64Array.from(grid, (t) => top - slope * Math.sqrt(t))
  return {
    kind: 'sustained',
    grid,
    releaseGrid: [0, 50, 200],
    bands: bandCentres(4),
    notes: [
      {
        midi: 60,
        velocity: 0.6,
        tuning: -12,
        b: 3.2e-4,
        sustain: 9,
        vibratoHz: 5.5,
        vibratoCents: 12,
        partials: [1, 2, 5].map((k) => ({
          k,
          cents: k / 2,
          env: env(-10 - 3 * k, 0.1 * k),
          release: Float64Array.from([0, -6, -30]),
          beatHz: 1.25,
          beatDb: 2.4,
          beatPhase: 1,
        })),
        noise: bandCentres(4).map((_, b) => env(-40 - b, 0.2)),
      },
    ],
  }
}

describe('spectral model format', () => {
  it('round-trips a model within its quantisation', () => {
    const model = sampleModel()
    const back = decodeModel(encodeModel(model))
    expect(back.kind).toBe('sustained')
    expect(back.grid).toEqual(model.grid)
    expect(back.releaseGrid).toEqual(model.releaseGrid)
    expect(back.bands).toEqual(model.bands)
    const [a, b] = [model.notes[0]!, back.notes[0]!]
    expect(b.midi).toBe(60)
    expect(b.velocity).toBeCloseTo(0.6)
    expect(b.tuning).toBe(-12)
    expect(b.b).toBeCloseTo(3.2e-4, 8)
    expect(b.sustain).toBe(9)
    expect(b.vibratoHz).toBeCloseTo(5.5, 1)
    expect(b.vibratoCents).toBeCloseTo(12, 0)
    a.partials.forEach((p, i) => {
      const q = b.partials[i]!
      expect(q.k).toBe(p.k)
      expect(Math.abs(q.cents - p.cents)).toBeLessThanOrEqual(0.25)
      expect(Math.abs(q.beatHz - p.beatHz)).toBeLessThanOrEqual(0.025)
      expect(Math.abs(q.beatDb - p.beatDb)).toBeLessThanOrEqual(0.05)
      p.env.forEach((v, j) => expect(Math.abs(q.env[j]! - v)).toBeLessThanOrEqual(0.75))
      p.release!.forEach((v, j) => expect(Math.abs(q.release![j]! - v)).toBeLessThanOrEqual(0.75))
    })
    a.noise.forEach((env, band) =>
      env.forEach((v, j) => expect(Math.abs(b.noise[band]![j]! - v)).toBeLessThanOrEqual(0.75)),
    )
  })

  it('rejects data that is not a model', () => {
    const data = encodeModel(sampleModel())
    expect(() => decodeModel(data.subarray(0, data.length - 3))).toThrow(ModelFormatError)
    const bad = data.slice()
    bad[0] = 0
    expect(() => decodeModel(bad)).toThrow(ModelFormatError)
  })

  it('keeps the piano model compact', () => {
    const size = readFileSync(join(DATA_DIR, 'piano.bin')).length
    expect(size).toBeLessThan(50 * 1024)
  })
})

describe('spectral model loading', () => {
  it('renders a spectral preset only after its model is loaded', async () => {
    const p = Object.fromEntries(
      Object.entries(SPECTRAL.piano.params).map(([k, s]) => [k, s.default]),
    )
    const input = { f: 261.63, midi: 60, hold: 0.5, vel: 1, p, sr: SR, n: SR, rng: mulberry32(1) }
    expect(() => SPECTRAL.piano.render(input)).toThrow(/data file "piano.bin" is not loaded/)

    const requests: string[] = []
    setDataSource(async (file) => {
      requests.push(file)
      return readFileSync(join(DATA_DIR, file))
    })
    const doc = newScore()
    doc.tracks[0]!.instrument = { preset: 'piano', params: p }
    expect(dataFilesFor(doc)).toEqual(['piano.bin'])
    await Promise.all([loadDataFor(doc), loadDataFor(doc)])
    await loadDataFor(doc)
    expect(requests).toEqual(['piano.bin'])
    expect(isDataLoaded('piano.bin')).toBe(true)
    expect(SPECTRAL.piano.render(input).some((v) => v !== 0)).toBe(true)
  })
})

describe('spectral analysis', () => {
  const grid = GRID_MS
  const ms = (t: number) => grid.indexOf(t)

  it('measures the inharmonicity and each partial’s decay of a struck tone', () => {
    const f0 = 220
    const b = 1e-4
    const n = 3 * SR
    const x = new Float64Array(n)
    const start = Math.round(0.005 * SR)
    for (let k = 1; k <= 10; k++) {
      const hz = k * f0 * Math.sqrt(1 + b * k * k)
      const rate = (6 + 2 * k) / 8.686 // dB/s to nepers/s
      for (let i = start; i < n; i++) {
        const t = (i - start) / SR
        x[i] = x[i]! + (0.3 / k) * Math.exp(-rate * t) * Math.sin(2 * Math.PI * hz * t)
      }
    }
    const note = analyseNote(x, 57, 1, { kind: 'decaying' })
    expect(Math.abs(note.b - b)).toBeLessThan(2e-5)
    expect(note.partials.map((p) => p.k)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    for (const p of note.partials) {
      // dB lost between 100 ms and 1.6 s: (6 + 2k) dB/s × 1.5 s
      const lost = p.env[ms(100)]! - p.env[ms(1600)]!
      expect(Math.abs(lost - (6 + 2 * p.k) * 1.5), `partial ${p.k}`).toBeLessThan(1)
      // level relative to the fundamental: −20 log10 k
      const relative = p.env[ms(250)]! - note.partials[0]!.env[ms(250)]!
      const expected = -20 * Math.log10(p.k) - 2 * (p.k - 1) * 0.25
      expect(Math.abs(relative - expected), `partial ${p.k}`).toBeLessThan(1)
      expect(Math.abs(p.cents)).toBeLessThan(1)
    }
  })

  /** Six harmonics of 220 Hz held from `from` seconds on, 2 s long. */
  const held = (from: number) =>
    Float64Array.from({ length: 2 * SR }, (_, i) => {
      let y = 0
      for (let k = 1; k <= 6; k++)
        y += (0.2 / k) * Math.sin((2 * Math.PI * 220 * k * i) / SR + k) * (i < 1.8 * SR ? 1 : 0)
      return y * Math.max(0, Math.min(1, (i / SR - from) / 0.03 + (from ? 0 : 1)))
    })

  it('finds no noise at the start of a held note whose recording opens in mid-sound', () => {
    const note = analyseNote(held(0), 57, 0.6, { kind: 'sustained' })
    const level = (j: number) =>
      10 * Math.log10(note.noise.reduce((sum, env) => sum + 10 ** (env[j]! / 10), 0))
    expect(level(0)).toBeLessThan(level(4) + 3)
  })

  it('keeps the attack noise of a struck note whose recording opens at its attack', () => {
    const rng = mulberry32(3)
    const x = Float64Array.from({ length: 2 * SR }, (_, i) => {
      const t = i / SR
      const tone = 0.3 * Math.sin(2 * Math.PI * 220 * t) * Math.exp(-3 * t)
      return tone + 0.3 * (2 * rng.next() - 1) * Math.exp(-t / 0.003)
    })
    const note = analyseNote(x, 57, 0.6, { kind: 'decaying' })
    const level = (j: number) =>
      10 * Math.log10(note.noise.reduce((sum, env) => sum + 10 ** (env[j]! / 10), 0))
    expect(level(0)).toBeGreaterThan(level(grid.indexOf(20)) + 15)
  })

  it('starts a held note at its attack, not at the rumble its recording opens with', () => {
    // digital silence, then an offset with a 7 Hz rumble, and the note after 0.7 s
    const x = held(0.7).map((v, i) =>
      i < 0.006 * SR ? 0 : v + 0.05 + 0.02 * Math.sin((2 * Math.PI * 7 * i) / SR),
    )
    const note = analyseNote(x, 57, 0.6, { kind: 'sustained' })
    const level = (j: number) =>
      10 * Math.log10(note.partials.reduce((sum, { env }) => sum + 10 ** (env[j]! / 10), 0))
    expect(level(note.sustain)).toBeLessThan(level(grid.indexOf(100)) + 3)
  })

  it('keeps a held note whose recording swells within 4 dB of its first half second', () => {
    // 14 dB louder from 0.9 s on than in the first half second
    const x = held(0).map((v, i) => v * 5 ** Math.max(0, Math.min(1, (i / SR - 0.5) / 0.4)))
    const note = analyseNote(x, 57, 0.6, { kind: 'sustained' })
    const level = (j: number) =>
      10 * Math.log10(note.partials.reduce((sum, { env }) => sum + 10 ** (env[j]! / 10), 0))
    expect(level(note.sustain) - level(ms(250))).toBeLessThan(4.5)
    // every partial comes down alike
    const [first, last] = [note.partials[0]!.env, note.partials.at(-1)!.env]
    expect(first[note.sustain]! - last[note.sustain]!).toBeCloseTo(
      first[ms(250)]! - last[ms(250)]!,
      0,
    )
  })

  it('measures the vibrato, sustain and release of a held tone', () => {
    const f0 = 440
    const n = Math.round(2.6 * SR)
    const x = new Float64Array(n)
    const start = Math.round(0.005 * SR)
    const releaseAt = Math.round(2.0 * SR)
    let phase = 0
    for (let i = start; i < n; i++) {
      const t = (i - start) / SR
      const level =
        Math.min(1, t / 0.08) * (i < releaseAt ? 1 : Math.exp(-(i - releaseAt) / (0.05 * SR)))
      for (let k = 1; k <= 6; k++) x[i] = x[i]! + ((0.2 * level) / k) * Math.sin(k * phase)
      phase += (2 * Math.PI * f0 * 2 ** ((20 * Math.sin(2 * Math.PI * 5.5 * t)) / 1200)) / SR
    }
    const note = analyseNote(x, 69, 0.6, { kind: 'sustained' })
    expect(note.vibratoHz).toBeCloseTo(5.5, 0)
    expect(Math.abs(note.vibratoCents - 20)).toBeLessThan(4)
    expect(note.partials.map((p) => p.k)).toEqual([1, 2, 3, 4, 5, 6])
    expect(grid[note.sustain]!).toBeGreaterThanOrEqual(1000)
    expect(grid[note.sustain]!).toBeLessThan(2000)
    for (const p of note.partials) {
      const relative = p.env[note.sustain]! - note.partials[0]!.env[note.sustain]!
      expect(Math.abs(relative + 20 * Math.log10(p.k)), `partial ${p.k}`).toBeLessThan(1.5)
      // 50 ms time constant: −8.7 dB at 60 ms and −17 dB at 100 ms… after the release
      expect(p.release![0]!).toBeCloseTo(0, 0)
      expect(p.release![4]!).toBeLessThan(-6)
    }
  })
})
