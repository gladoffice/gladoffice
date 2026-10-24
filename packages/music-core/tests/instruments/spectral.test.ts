// SPDX-License-Identifier: Apache-2.0
/** Instruments resynthesized from analysed recordings (docs/spec/music.md, Realism). */
import { expect, it } from 'vitest'
import { SPECTRAL } from '../../src/synth/instruments/spectral'
import { mtof } from '../../src/synth/instruments/voice'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { dataOf } from '../../src/synth/data'
import { decodeModel } from '../../src/synth/spectral/format'
import { renderSpectral } from '../../src/synth/spectral/voice'
import { mulberry32 } from '../../src/synth/prng'
import { fitPartials, longSpectrum } from '../../tools/analyze/spectral-partials'
import { distance as canonicalDistance } from '../../tools/analyze/score'
import { distance as diagnosticDistance } from '../../tools/analyze/spectral-distance'
import { cents, checkFamily, pitchOf, render, rmsAt } from './family'

const SR = 44_100

loadDataFromDisk()

it('piano model data decodes and renders deterministically', () => {
  const bytes = dataOf('piano.bin')
  const model = decodeModel(bytes)
  expect(bytes.length).toBeLessThanOrEqual(50 * 1024)
  expect(model.kind).toBe('decaying')
  expect(model.notes.length).toBeGreaterThan(80)
  expect(model.calibration?.keys?.pitches).toEqual(Array.from({ length: 88 }, (_, i) => 21 + i))
  expect(model.calibration?.keys?.levels.length).toBe(88 * 3 * 6)
  for (const midi of [24, 61, 105]) {
    const a = render(SPECTRAL.piano, midi, 0.4, 0.45)
    const b = render(SPECTRAL.piano, midi, 0.4, 0.45)
    expect(a.every((v, i) => Number.isFinite(v) && v === b[i])).toBe(true)
  }
})

it('long and attack diagnostics preserve the canonical spectral distance', () => {
  const real = Float64Array.from(
    { length: SR / 2 },
    (_, i) =>
      Math.exp(-i / SR) *
      (Math.sin((2 * Math.PI * 220 * i) / SR) + 0.3 * Math.sin((2 * Math.PI * 445 * i) / SR)),
  )
  const ours = real.map((value, i) => value * (1 + 0.2 * Math.sin(i / 500)))
  for (const seconds of [0.15, 0.5]) {
    const expected = canonicalDistance(ours, real, seconds)
    const actual = diagnosticDistance(ours, real, seconds)
    expect(actual.envelope).toBeCloseTo(expected.envelope, 8)
    expect(actual.mfcc).toBeCloseTo(expected.mfcc, 8)
  }
})

it('piano undamped treble keeps ringing after key release', () => {
  for (const midi of [90, 96, 105]) {
    const released = render(SPECTRAL.piano, midi, 0.1, 0.6)
    const held = render(SPECTRAL.piano, midi, 3, 0.6)
    expect(released.length / SR).toBeGreaterThan(3)
    expect(rmsAt(released, 0.7, 1.2), `MIDI ${midi}`).toBeGreaterThan(0.95 * rmsAt(held, 0.7, 1.2))
  }
})

it('piano damper decay is independent of the allocated tail length', () => {
  const voice = SPECTRAL.piano
  const p = Object.fromEntries(
    Object.entries(voice.params).map(([key, spec]) => [key, spec.default]),
  )
  const hold = 0.15
  const note = (seconds: number) =>
    voice.render({
      f: mtof(60),
      midi: 60,
      vel: 0.6,
      hold,
      p,
      sr: SR,
      n: Math.ceil(seconds * SR),
      rng: mulberry32(1),
    })
  const short = note(hold + 1.5 * p.release! + 0.01)
  const long = note(voice.seconds(p, hold))
  let error = 0
  let power = 0
  for (let i = 0; i < 0.5 * SR; i++) {
    error += (short[i]! - long[i]!) ** 2
    power += short[i]! ** 2
  }
  expect(Math.sqrt(error / power)).toBeLessThan(1e-6)
})

it('inaudible spectral modes fade out instead of holding their storage floor', () => {
  const audio = renderSpectral(
    {
      calibration: {
        pitches: [69],
        times: [0],
        frequencies: [440],
        levels: Float64Array.from([6, 6, 6]),
      },
      kind: 'decaying',
      grid: [0, 100, 200, 400, 1000],
      releaseGrid: [],
      bands: [1000],
      notes: [
        {
          midi: 69,
          velocity: 1,
          tuning: 0,
          b: 0,
          sustain: -1,
          vibratoHz: 0,
          vibratoCents: 0,
          noise: [Float64Array.from([-127.5, -127.5, -127.5, -127.5, -127.5])],
          partials: [
            {
              k: 1,
              cents: 0,
              beatHz: 0,
              beatDb: 0,
              beatPhase: 0,
              env: Float64Array.from([-20, -20, -20, -127.5, -127.5]),
            },
          ],
        },
      ],
    },
    { midi: 69, f: 440, vel: 1, hold: 2, p: {}, sr: SR, n: SR, rng: mulberry32(1) },
  )
  expect(rmsAt(audio, 0.1, 0.15)).toBeGreaterThan(0.06)
  expect(rmsAt(audio, 0.33, 0.36)).toBeLessThan(1e-9)
})

it('piano velocity morphs smoothly between recorded dynamics', () => {
  const midi = 48
  const centres = [0.3, 0.45, 0.6, 0.8, 1].map((velocity) =>
    centroid(render(SPECTRAL.piano, midi, 0.6, velocity)),
  )
  for (const [lo, middle, hi] of [
    [0, 1, 2],
    [2, 3, 4],
  ]) {
    expect(centres[middle!]!).toBeGreaterThan(centres[lo!]!)
    expect(centres[middle!]!).toBeLessThan(centres[hi!]!)
  }
  for (const velocity of [0.45, 0.6, 0.8]) {
    const a = render(SPECTRAL.piano, midi, 0.4, velocity - 0.0001)
    const b = render(SPECTRAL.piano, midi, 0.4, velocity + 0.0001)
    let error = 0
    let power = 0
    for (let i = 0; i < SR / 2; i++) {
      error += (a[i]! - b[i]!) ** 2
      power += a[i]! ** 2
    }
    expect(Math.sqrt(error / power), `velocity ${velocity}`).toBeLessThan(0.02)
  }
})
it('piano chromatic interpolation has no discontinuities at analysed keys', () => {
  for (const midi of [36, 60, 84, 99]) {
    const a = render(SPECTRAL.piano, midi - 0.0001, 0.3, 0.6)
    const b = render(SPECTRAL.piano, midi + 0.0001, 0.3, 0.6)
    let error = 0
    let power = 0
    for (let i = 0; i < 0.3 * SR; i++) {
      error += (a[i]! - b[i]!) ** 2
      power += a[i]! ** 2
    }
    expect(Math.sqrt(error / power), `MIDI ${midi}`).toBeLessThan(0.02)
  }
})

it('long diagnostics count silence after a short render without changing its level', () => {
  const short = Float64Array.from({ length: SR / 4 }, (_, i) =>
    Math.sin((2 * Math.PI * 220 * i) / SR),
  )
  const padded = new Float64Array(SR)
  padded.set(short)
  const actual = diagnosticDistance(short, padded, 1, true)
  expect(actual.envelope).toBeLessThan(1e-10)
  expect(actual.mfcc).toBeLessThan(1e-10)
})

// A piano's stiff strings stretch its partials, so a periodicity pitch tracker reads the
// low bass sharp and jumps an octave on some top notes, as it does on the recordings: the
// shared check runs where it is meaningful and the tests below measure the partials.
checkFamily('spectral', SPECTRAL, {
  budget: 40,
  sustained: ['violin', 'viola', 'cello', 'doubleBass', 'fiddle', 'stringSection'],
  // Equal-temperament tracking is checked with stretch disabled; the default grand
  // tuning has its own test against the measured treble stretch below.
  pitchParams: { piano: { stretch: 0 } },
  // as a pitch tracker would on the recordings: the top violin notes' few partials drown in
  // their bow noise, and the cello's and bass's lowest fundamentals are weak
  pitchNotes: {
    piano: [36, 48, 65, 96],
    violin: [55, 67, 80, 96],
    fiddle: [55, 67, 80, 96],
    cello: [41, 50, 58, 81],
    doubleBass: [33, 40, 48, 67],
    stringSection: [33, 50, 65, 96],
  },
})

/** Power-weighted mean frequency (Hz) of a Hann-windowed stretch, by direct DFT on a grid. */
function centroid(x: Float64Array, from = 0.02, to = 0.3) {
  const start = Math.round(from * SR)
  const n = Math.round((to - from) * SR)
  let num = 0
  let den = 0
  for (let hz = 50; hz < 10_000; hz += 25) {
    let re = 0
    let im = 0
    for (let i = 0; i < n; i += 2) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n)
      const v = w * x[start + i]!
      re += v * Math.cos((2 * Math.PI * hz * i) / SR)
      im += v * Math.sin((2 * Math.PI * hz * i) / SR)
    }
    const power = re * re + im * im
    num += hz * power
    den += power
  }
  return num / den
}

it('piano velocity brightens the tone', () => {
  const ratios = [36, 48, 60, 72].map((midi) => {
    const soft = centroid(render(SPECTRAL.piano, midi, 1, 0.3))
    const loud = centroid(render(SPECTRAL.piano, midi, 1, 1))
    expect(loud, `MIDI ${midi}`).toBeGreaterThan(1.05 * soft)
    return loud / soft
  })
  expect(ratios.reduce((s, r) => s + r, 0) / ratios.length).toBeGreaterThan(1.25)
})

it('piano brightness shifts the timbre as velocity does', () => {
  const dark = render(SPECTRAL.piano, 48, 1, 0.6, { brightness: 0 })
  const bright = render(SPECTRAL.piano, 48, 1, 0.6, { brightness: 1 })
  expect(centroid(bright)).toBeGreaterThan(1.3 * centroid(dark))
})

it('piano decay stretches the sound and releasing a key damps it', () => {
  const short = render(SPECTRAL.piano, 60, 3, 1, { decay: 0.5 })
  const long = render(SPECTRAL.piano, 60, 3, 1, { decay: 2 })
  expect(rmsAt(long, 2, 2.5)).toBeGreaterThan(2 * rmsAt(short, 2, 2.5))
  const staccato = render(SPECTRAL.piano, 60, 0.2)
  const held = render(SPECTRAL.piano, 60, 2)
  expect(rmsAt(staccato, 0.45, 0.55)).toBeLessThan(0.1 * rmsAt(held, 0.45, 0.55))
})

it('piano is in tune by its loud low partials across the range', () => {
  for (const midi of [22, 27, 33, 40, 50, 61, 71, 83, 95, 105]) {
    const x = render(SPECTRAL.piano, midi, 2, 1, { stretch: 0 })
    const size = 1 << 17
    const db = longSpectrum(x, Math.round(0.05 * SR), SR, size)
    const { peaks } = fitPartials(db, SR / size, mtof(midi), 18_000, 8)
    let sum = 0
    let weight = 0
    for (const p of peaks) {
      const w = 10 ** (p.db / 10)
      sum += w * 1200 * Math.log2(p.hz / (p.k * mtof(midi)))
      weight += w
    }
    expect(Math.abs(sum / weight), `MIDI ${midi}`).toBeLessThan(5)
  }
})

it('piano default keeps the recorded grand’s stretched tuning', () => {
  const plain = render(SPECTRAL.piano, 105, 1, 1, { stretch: 0 })
  const stretched = render(SPECTRAL.piano, 105, 1)
  const at = (x: Float64Array) => pitchOf(x.subarray(Math.round(0.06 * SR)), mtof(105))
  expect(cents(at(stretched), at(plain))).toBeGreaterThan(15)
})

it('bowed strings hold while bowed and stop when the bow leaves', () => {
  for (const name of ['violin', 'viola', 'cello', 'doubleBass'] as const) {
    const voice = SPECTRAL[name]
    const mid = Math.round((voice.range[0] + voice.range[1]) / 2)
    const long = render(voice, mid, 3)
    expect(rmsAt(long, 2.4, 2.8), name).toBeGreaterThan(0.5 * rmsAt(long, 0.5, 0.9))
    const short = render(voice, mid, 0.5)
    expect(rmsAt(short, 0.95, 1.05), name).toBeLessThan(0.1 * rmsAt(short, 0.2, 0.4))
  }
})

it('string vibrato is a parameter on top of the recordings', () => {
  const plain = render(SPECTRAL.violin, 69, 2, 0.6, { vibrato: 0 })
  const wide = render(SPECTRAL.violin, 69, 2, 0.6, { vibrato: 40 })
  const pitches = (x: Float64Array) =>
    Array.from({ length: 12 }, (_, i) => {
      const from = Math.round((0.8 + i * 0.08) * SR)
      return cents(pitchOf(x.subarray(from, from + 6000), mtof(69)), mtof(69))
    })
  const spread = (list: number[]) => Math.max(...list) - Math.min(...list)
  expect(spread(pitches(plain))).toBeLessThan(5)
  expect(spread(pitches(wide))).toBeGreaterThan(30)
})

it('a string section is several players of the part that holds the note', () => {
  const solo = render(SPECTRAL.violin, 76, 1.5, 0.6, { vibrato: 0 })
  const section = render(SPECTRAL.stringSection, 76, 1.5, 0.6, { vibrato: 0 })
  // detuned players beat against each other: the level fluctuates more than one player's
  const wobble = (x: Float64Array) => {
    const levels = Array.from({ length: 40 }, (_, i) => rmsAt(x, 0.4 + i * 0.02, 0.42 + i * 0.02))
    const mean = levels.reduce((s, v) => s + v, 0) / levels.length
    return Math.sqrt(levels.reduce((s, v) => s + (v - mean) ** 2, 0) / levels.length) / mean
  }
  expect(wobble(section)).toBeGreaterThan(wobble(solo))
  expect(SPECTRAL.stringSection.data).toEqual([
    'doubleBass.bin',
    'cello.bin',
    'viola.bin',
    'violin.bin',
  ])
})

it('bowed strings are in tune by their partials across the range', () => {
  for (const name of ['violin', 'viola', 'cello', 'doubleBass'] as const) {
    const [low, high] = SPECTRAL[name].range
    for (let midi = low; midi <= high; midi += 7) {
      const x = render(SPECTRAL[name], midi, 2, 1, { vibrato: 0 })
      const size = 1 << 17
      const db = longSpectrum(x, Math.round(0.4 * SR), SR, size)
      const { peaks } = fitPartials(db, SR / size, mtof(midi), 18_000, 3)
      const first = peaks.find((p) => p.k <= 2)!
      expect(Math.abs(cents(first.hz / first.k, mtof(midi))), `${name} MIDI ${midi}`).toBeLessThan(
        3,
      )
    }
  }
})
