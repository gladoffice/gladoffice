// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { decodeModel } from '../../src/synth/spectral/format'
import { REEDS } from '../../src/synth/instruments/reeds'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { cents, checkFamily, pitchOf, render, rms, rmsAt } from './family'

loadDataFromDisk()

it.each(['accordion', 'bandoneon', 'bagpipe'] as const)(
  '%s decodes its model and renders deterministically',
  (name) => {
    const voice = REEDS[name]
    const bytes = readFileSync(new URL(`../../models/reeds-${name}.bin`, import.meta.url))
    const model = decodeModel(bytes)
    expect(bytes.length).toBeLessThan(50_000)
    expect(model.kind).toBe('sustained')
    expect(model.notes.length).toBeGreaterThan(0)
    expect(model.notes.every((note) => note.partials.length > 0)).toBe(true)
    const a = render(voice, 72, 0.8)
    const b = render(voice, 72, 0.8)
    expect(a.every((value, i) => value === b[i] && Number.isFinite(value))).toBe(true)
  },
)

checkFamily('reeds', REEDS, {
  budget: 30,
  sustained: ['accordion', 'bandoneon', 'bagpipe'],
  pitchParams: { bagpipe: { drone: 0 } },
})

it('bagpipe decodes measured drone harmonics without recorded waveforms', () => {
  const bytes = readFileSync(new URL('../../models/reeds-drones.json', import.meta.url))
  const amplitudes: number[] = JSON.parse(bytes.toString())
  expect(bytes.length).toBeLessThan(1000)
  expect(amplitudes).toHaveLength(32)
  expect(amplitudes.every((value) => Number.isFinite(value) && value >= 0)).toBe(true)
  expect(amplitudes.reduce((sum, value) => sum + (value * value) / 2, 0)).toBeCloseTo(1, 3)
})

it.each(['accordion', 'bagpipe'] as const)('%s tone control changes the rendered sound', (name) => {
  const voice = REEDS[name]
  const dark = render(voice, 72, 1, 1, { tone: voice.params.tone.min })
  const bright = render(voice, 72, 1, 1, { tone: voice.params.tone.max })
  expect(filteredLevel(bright, 'highpass', 2500) / rms(bright)).toBeGreaterThan(
    (1.2 * filteredLevel(dark, 'highpass', 2500)) / rms(dark),
  )
})

it.each(Object.entries(REEDS))('%s stays in tune through its beating and swell', (name, voice) => {
  const [low, high] = voice.range
  const middle = Math.round((low + high) / 2)
  let worst = 0
  for (const midi of [low, Math.round((low + middle) / 2), middle, high]) {
    const x = render(voice, midi, 1.6, 1, name === 'bagpipe' ? { drone: 0 } : {})
    for (const from of [0.3, 0.55, 0.8, 1.05]) {
      const error = Math.abs(
        cents(pitchOf(x.subarray(Math.round(from * 44_100)), mtof(midi)), mtof(midi)),
      )
      expect(error, `MIDI ${midi} at ${from} s`).toBeLessThan(10)
      worst = Math.max(worst, error)
    }
  }
  console.log(`${name}: worst pitch error ${worst.toFixed(2)} cents`)
})

/** Relative variation of 20 ms RMS windows over half a second. */
function modulation(x: Float64Array): number {
  const levels = Array.from({ length: 25 }, (_, i) => rmsAt(x, 0.5 + i * 0.02, 0.52 + i * 0.02))
  const mean = levels.reduce((sum, level) => sum + level, 0) / levels.length
  return (
    Math.sqrt(levels.reduce((sum, level) => sum + (level - mean) ** 2, 0) / levels.length) / mean
  )
}

function filteredLevel(x: Float64Array, kind: 'lowpass' | 'highpass', hz: number): number {
  const filtered = x.slice()
  biquad(filtered, kind, hz, Math.SQRT1_2, 44_100)
  biquad(filtered, kind, hz, Math.SQRT1_2, 44_100)
  return rmsAt(filtered, 0.3, 1.3)
}

it('accordion has stronger musette beating than bandoneon over half a second', () => {
  const wet = modulation(render(REEDS.accordion, 69, 1.5))
  const dry = modulation(render(REEDS.bandoneon, 69, 1.5))
  expect(wet).toBeGreaterThan(0.06)
  expect(wet).toBeGreaterThan(dry * 2)
  const unison = modulation(render(REEDS.accordion, 69, 1.5, 1, { detune: 0 }))
  expect(wet).toBeGreaterThan(unison * 3)
})

it('bandoneon sounds octave reed ranks deterministically', () => {
  const first = render(REEDS.bandoneon, 60, 1.5)
  const again = render(REEDS.bandoneon, 60, 1.5)
  expect(first.every((v, i) => v === again[i])).toBe(true)
  const amplitude = (hz: number) => {
    let re = 0
    let im = 0
    for (let i = 22050; i < 44100; i++) {
      const phase = (2 * Math.PI * hz * i) / 44100
      re += first[i]! * Math.cos(phase)
      im += first[i]! * Math.sin(phase)
    }
    return Math.hypot(re, im)
  }
  expect(amplitude(2 * mtof(60))).toBeGreaterThan(amplitude(mtof(60)) * 0.65)
})

it('bagpipe drones sound below 250 Hz throughout a held top chanter note', () => {
  const withDrones = render(REEDS.bagpipe, 81, 2)
  const chanter = render(REEDS.bagpipe, 81, 2, 1, { drone: 0 })
  expect(filteredLevel(withDrones, 'lowpass', 250)).toBeGreaterThan(0.04)
  expect(filteredLevel(withDrones, 'lowpass', 250)).toBeGreaterThan(
    filteredLevel(chanter, 'lowpass', 250) * 10,
  )
  const drones = withDrones.map((sample, i) => sample - chanter[i]!)
  expect(rmsAt(drones, 1.7, 1.9)).toBeGreaterThan(rmsAt(drones, 0.1, 0.3) * 0.95)
})

it('bagpipe drone pitch follows its tonic independently of the chanter', () => {
  const chanter = render(REEDS.bagpipe, 81, 1.5, 1, { drone: 0 })
  for (const tonic of [57, 60]) {
    const pipes = render(REEDS.bagpipe, 81, 1.5, 1, { pitch: tonic })
    const drones = pipes.map((sample, i) => sample - chanter[i]!)
    const bass = mtof(tonic - 24)
    expect(Math.abs(cents(pitchOf(drones.subarray(13_230), bass), bass))).toBeLessThan(2)
    expect(rms(drones)).toBeGreaterThan(0.04)
  }
})

it('bellows swell grows the free reeds after their initial attack', () => {
  for (const voice of [REEDS.accordion, REEDS.bandoneon]) {
    const x = render(voice, 69, 2, 1, { detune: 0, swell: 0.4 })
    expect(rmsAt(x, 0.6, 0.8)).toBeGreaterThan(rmsAt(x, 0.05, 0.15) * 1.2)
  }
})

it('accordion holds interpolated notes beyond their reference durations', () => {
  const note = render(REEDS.accordion, 63, 3, 1, { detune: 0 })
  expect(rmsAt(note, 2.4, 2.8)).toBeGreaterThan(0.4 * rmsAt(note, 0.3, 0.5))
})

it('bandoneon holds its measured spectrum beyond the short reference cuts', () => {
  const note = render(REEDS.bandoneon, 67, 4, 1, { detune: 0 })
  expect(rmsAt(note, 3.2, 3.8)).toBeGreaterThan(0.7 * rmsAt(note, 0.6, 0.8))
  const released = render(REEDS.bandoneon, 67, 0.4)
  expect(rmsAt(released, 0.51, 0.52)).toBeLessThan(0.05 * rmsAt(note, 0.3, 0.4))
})

it('bandoneon tone and brightness controls change the rendered sound', () => {
  for (const param of ['tone', 'brightness'] as const) {
    const voice = REEDS.bandoneon
    const dark = render(voice, 67, 1.5, 1, { [param]: voice.params[param].min })
    const bright = render(voice, 67, 1.5, 1, { [param]: voice.params[param].max })
    expect(filteredLevel(bright, 'highpass', 1800) / rms(bright)).toBeGreaterThan(
      (1.2 * filteredLevel(dark, 'highpass', 1800)) / rms(dark),
    )
  }
})

it('bandoneon detune moves the upper octave rank', () => {
  const plain = render(REEDS.bandoneon, 60, 2, 1, { detune: 0 })
  const detuned = render(REEDS.bandoneon, 60, 2, 1, { detune: 5 })
  const difference = detuned.map((sample, i) => sample - plain[i]!)
  expect(rmsAt(difference, 0.6, 1.6)).toBeGreaterThan(0.2 * rmsAt(plain, 0.6, 1.6))
  expect(Math.abs(cents(pitchOf(detuned.subarray(22050), mtof(60)), mtof(60)))).toBeLessThan(10)
})
