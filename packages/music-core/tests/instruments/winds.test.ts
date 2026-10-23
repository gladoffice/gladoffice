// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { dataOf } from '../../src/synth/data'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { decodeModel } from '../../src/synth/spectral/format'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { WINDS } from '../../src/synth/instruments/winds'
import { cents, checkFamily, pitchOf, render, rmsAt } from './family'

loadDataFromDisk()

for (const [name, voice] of Object.entries(WINDS)) {
  it(`${name} loads compact spectral data and renders deterministically`, () => {
    expect(voice.data).toContain(`winds-${name}.bin`)
    const files = voice.data!.map(dataOf)
    expect(files.reduce((bytes, file) => bytes + file.byteLength, 0)).toBeLessThanOrEqual(50_000)
    for (const bytes of files) {
      const model = decodeModel(bytes)
      expect(model.kind).toBe('sustained')
      expect(model.notes.length).toBeGreaterThan(1)
      expect(model.notes.every((note) => note.partials.length > 0)).toBe(true)
    }
    for (const velocity of [0.3, 0.6, 1]) {
      const first = render(voice, 72, 0.6, velocity)
      const second = render(voice, 72, 0.6, velocity)
      expect(first.every((value, i) => Number.isFinite(value) && value === second[i])).toBe(true)
      expect(rmsAt(first, 0.1, 0.4)).toBeGreaterThan(0.005)
    }
  })
}

checkFamily('winds', WINDS, {
  budget: 30,
  sustained: ['clarinet', 'saxophone', 'harmonica'],
  pitchParams: { clarinet: { vibrato: 0 }, saxophone: { vibrato: 0 } },
})

/** Hann-windowed energy at one harmonic after the attack. */
function harmonicEnergy(x: Float64Array, frequency: number): number {
  const start = Math.round(0.25 * 44_100)
  const length = Math.round(0.5 * 44_100)
  let re = 0
  let im = 0
  for (let i = 0; i < length; i++) {
    const sample = x[start + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (length - 1)))
    const phase = (2 * Math.PI * frequency * i) / 44_100
    re += sample * Math.cos(phase)
    im += sample * Math.sin(phase)
  }
  return re * re + im * im
}

function highFrequencyShare(x: Float64Array): number {
  const high = x.slice()
  biquad(high, 'highpass', 2000, Math.SQRT1_2, 44_100)
  return (rmsAt(high, 0.25, 0.75) / rmsAt(x, 0.25, 0.75)) ** 2
}

it('clarinet low register has a stronger third harmonic than second harmonic', () => {
  const x = render(WINDS.clarinet, 50, 1, 1, { vibrato: 0 })
  expect(harmonicEnergy(x, 3 * mtof(50))).toBeGreaterThan(8 * harmonicEnergy(x, 2 * mtof(50)))
})

it('clarinet upper register has a greater share of even harmonics', () => {
  const evenShare = (midi: number) => {
    const x = render(WINDS.clarinet, midi, 1, 1, { vibrato: 0 })
    return harmonicEnergy(x, 2 * mtof(midi)) / harmonicEnergy(x, 3 * mtof(midi))
  }
  expect(evenShare(82)).toBeGreaterThan(4 * evenShare(50))
})

it('saxophone is brighter at velocity 1 than at velocity 0.3', () => {
  const soft = render(WINDS.saxophone, 62, 1, 0.3)
  const loud = render(WINDS.saxophone, 62, 1, 1)
  expect(highFrequencyShare(loud)).toBeGreaterThan(1.5 * highFrequencyShare(soft))
})

it('harmonica hand cupping darkens the tone', () => {
  const open = render(WINDS.harmonica, 72, 1, 1, { tone: 1 })
  const cupped = render(WINDS.harmonica, 72, 1, 1, { tone: 0 })
  expect(highFrequencyShare(open)).toBeGreaterThan(2 * highFrequencyShare(cupped))
})

it('wind vibrato changes a held note without changing its attack', () => {
  const plain = render(WINDS.saxophone, 64, 1.5, 1, { vibrato: 0 })
  const moving = render(WINDS.saxophone, 64, 1.5, 1, { vibrato: 2 })
  const difference = (time: number) => {
    const start = Math.round(time * 44_100)
    return Math.abs(
      cents(pitchOf(moving.subarray(start), mtof(64)), pitchOf(plain.subarray(start), mtof(64))),
    )
  }
  expect(difference(0.025)).toBeLessThan(3)
  expect(Math.max(...[0.6, 0.7, 0.8, 0.9].map(difference))).toBeGreaterThan(3)
})

it('wind release shortens the sounding tail', () => {
  for (const voice of Object.values(WINDS)) {
    const short = render(voice, 72, 0.4, 1, { release: 0.03 })
    const long = render(voice, 72, 0.4, 1, { release: 0.8 })
    expect(rmsAt(short, 0.5, 0.65)).toBeLessThan(rmsAt(long, 0.5, 0.65))
  }
})

it('short wind notes preserve the held note attack level', () => {
  for (const voice of Object.values(WINDS)) {
    const short = render(voice, 72, 0.05, 0.6)
    const held = render(voice, 72, 1, 0.6)
    const ratio = rmsAt(short, 0.01, 0.04) / rmsAt(held, 0.01, 0.04)
    expect(ratio).toBeGreaterThan(0.8)
    expect(ratio).toBeLessThan(1.2)
  }
})

it('wind pitch measurements report the worst error across the specified ranges', () => {
  for (const [name, voice] of Object.entries(WINDS)) {
    const [low, high] = voice.range
    const mid = Math.round((low + high) / 2)
    const errors = [low, Math.round((low + mid) / 2), mid, high].map((midi) => {
      const x = render(voice, midi, 1.5, 1, name === 'harmonica' ? {} : { vibrato: 0 })
      return Math.abs(cents(pitchOf(x.subarray(Math.round(0.3 * 44_100)), mtof(midi)), mtof(midi)))
    })
    const worst = Math.max(...errors)
    console.log(`${name}: worst pitch error ${worst.toFixed(2)} cents`)
    expect(worst).toBeLessThan(10)
  }
})
