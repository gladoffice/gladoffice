// SPDX-License-Identifier: Apache-2.0
/** Brass articulation, spectral character and the shared instrument checks. */
import { expect, it } from 'vitest'
import { BRASS } from '../../src/synth/instruments/brass'
import { biquad } from '../../src/synth/instruments/voice'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { dataOf } from '../../src/synth/data'
import { decodeModel } from '../../src/synth/spectral/format'
import { checkFamily, peak, render, rmsAt } from './family'

loadDataFromDisk()

for (const [name, voice] of Object.entries(BRASS)) {
  it(`${name} decodes its fitted data and renders it deterministically`, () => {
    const files = 'data' in voice ? (voice.data as string[]) : []
    expect(files.length).toBeGreaterThan(0)
    let size = 0
    for (const file of files) {
      const bytes = dataOf(file)
      size += bytes.length
      const model = decodeModel(bytes)
      expect(model.kind).toBe('sustained')
      expect(new Set(model.notes.map((note) => note.velocity)).size).toBe(3)
      expect(model.notes.every((note) => note.partials.length > 0)).toBe(true)
    }
    expect(size).toBeLessThanOrEqual(51_200)
    const midi = Math.round((voice.range[0] + voice.range[1]) / 2)
    const a = render(voice, midi, 0.4, 0.6, {}, 37)
    const b = render(voice, midi, 0.4, 0.6, {}, 37)
    expect(a.every((sample, i) => sample === b[i])).toBe(true)
    expect(rmsAt(a, 0.15, 0.35)).toBeGreaterThan(0.01)
  })
}

checkFamily('brass', BRASS, {
  budget: 30,
  sustained: ['trumpet', 'brassSection', 'frenchHorn'],
  pitchParams: {
    trumpet: { vibratoDepth: 0 },
    frenchHorn: { vibratoDepth: 0 },
  },
})

/** Relative energy above 2 kHz, independent of velocity's output gain. */
function brilliance(x: Float64Array, from: number, to: number): number {
  const high = x.slice()
  biquad(high, 'highpass', 2000, Math.SQRT1_2, 44_100)
  return (rmsAt(high, from, to) / rmsAt(x, from, to)) ** 2
}

it('trumpet attack control stretches its measured onset', () => {
  const fast = render(BRASS.trumpet, 69, 1, 1, { attack: 0.015 })
  const slow = render(BRASS.trumpet, 69, 1, 1, { attack: 0.3 })
  expect(rmsAt(slow, 0.01, 0.05)).toBeLessThan(0.75 * rmsAt(fast, 0.01, 0.05))
  expect(rmsAt(slow, 0.5, 0.8)).toBeGreaterThan(0.6 * rmsAt(fast, 0.5, 0.8))
})

it('trumpet is brighter at velocity 1 than at 0.3', () => {
  const loud = render(BRASS.trumpet, 69, 1, 1)
  const soft = render(BRASS.trumpet, 69, 1, 0.3)
  expect(brilliance(loud, 0.2, 0.5)).toBeGreaterThan(1.25 * brilliance(soft, 0.2, 0.5))
})

it('frenchHorn is darker than trumpet', () => {
  for (const midi of [54, 65, 77]) {
    const horn = render(BRASS.frenchHorn, midi)
    const trumpet = render(BRASS.trumpet, midi)
    expect(brilliance(horn, 0.2, 0.5), `MIDI ${midi}`).toBeLessThan(
      0.5 * brilliance(trumpet, 0.2, 0.5),
    )
  }
})

it('brassSection spreads player attacks into a slower swell', () => {
  const together = render(BRASS.brassSection, 62, 1, 1, { spread: 0, detune: 0 })
  const spread = render(BRASS.brassSection, 62, 1, 1, { spread: 0.08, detune: 0 })
  expect(rmsAt(spread, 0.01, 0.05)).toBeLessThan(0.8 * rmsAt(together, 0.01, 0.05))
  expect(rmsAt(spread, 0.3, 0.5)).toBeGreaterThan(0.04)
})

it('brass voices have comparable average levels at their middle notes', () => {
  const levels = Object.values(BRASS).map((voice) => {
    const midi = Math.round((voice.range[0] + voice.range[1]) / 2)
    return rmsAt(render(voice, midi), 0, 0.5)
  })
  expect(Math.max(...levels) / Math.min(...levels)).toBeLessThan(2)
})

it('brass controls produce finite audio and a silent release at their limits', () => {
  for (const voice of Object.values(BRASS)) {
    for (const [name, spec] of Object.entries(voice.params)) {
      for (const value of [spec.min, spec.max]) {
        const x = render(voice, voice.range[1], 0.15, 1, { [name]: value })
        expect(x.every(Number.isFinite), `${name} ${value}`).toBe(true)
        expect(peak(x), `${name} ${value}`).toBeLessThanOrEqual(1)
        expect(Math.abs(x[x.length - 1]!), `${name} ${value}`).toBeLessThan(0.002)
      }
    }
  }
})
