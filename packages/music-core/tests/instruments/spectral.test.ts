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
// shared check runs where it is meaningful and the test below measures the partials.
checkFamily('spectral', SPECTRAL, { budget: 40, pitchNotes: { piano: [36, 48, 65, 96] } })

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
