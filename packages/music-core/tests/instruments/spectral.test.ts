// SPDX-License-Identifier: Apache-2.0
/** Instruments resynthesized from analysed recordings (docs/spec/music.md, Realism). */
import { expect, it } from 'vitest'
import { SPECTRAL } from '../../src/synth/instruments/spectral'
import { mtof } from '../../src/synth/instruments/voice'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { fitPartials, longSpectrum } from '../../tools/analyze/spectral-partials'
import { cents, checkFamily, pitchOf, render, rmsAt } from './family'

const SR = 44_100

loadDataFromDisk()
// A piano's stiff strings stretch its partials, so a periodicity pitch tracker reads the
// low bass sharp and jumps an octave on some top notes, as it does on the recordings: the
// shared check runs where it is meaningful and the tests below measure the partials.
checkFamily('spectral', SPECTRAL, {
  budget: 40,
  sustained: ['violin', 'viola', 'cello', 'doubleBass', 'fiddle', 'stringSection'],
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
    const x = render(SPECTRAL.piano, midi, 2)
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

it('piano stretch keeps the recorded piano’s tuning', () => {
  const plain = render(SPECTRAL.piano, 105, 1)
  const stretched = render(SPECTRAL.piano, 105, 1, 1, { stretch: 1 })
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
