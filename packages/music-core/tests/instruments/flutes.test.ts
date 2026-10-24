// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { decodeModel } from '../../src/synth/spectral/format'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { FLUTES } from '../../src/synth/instruments/flutes'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { cents, checkFamily, peak, pitchOf, render, rmsAt } from './family'

loadDataFromDisk()

const SR = 44_100
const steady = { vibratoDepth: 0 }

checkFamily('flutes', FLUTES, {
  budget: 30,
  sustained: ['flute', 'dizi', 'shakuhachi', 'quena', 'ney'],
  pitchParams: Object.fromEntries(Object.keys(FLUTES).map((name) => [name, steady])),
})

/** Hann-windowed power at one frequency, away from the attack and release. */
function powerAt(x: Float64Array, frequency: number): number {
  const start = Math.round(0.35 * SR)
  const n = 16_384
  const w = (2 * Math.PI * frequency) / SR
  const cw = Math.cos(w)
  const sw = Math.sin(w)
  let c = 1
  let s = 0
  let re = 0
  let im = 0
  for (let i = 0; i < n; i++) {
    const sample = x[start + i]! * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)))
    re += sample * c
    im += sample * s
    const nc = c * cw - s * sw
    s = s * cw + c * sw
    c = nc
  }
  return (re * re + im * im) / (n * n)
}

function noiseFloor(x: Float64Array, f: number): number {
  let power = 0
  for (let k = 1; k <= 10; k++) power += powerAt(x, (k + 0.5) * f)
  return power / powerAt(x, f)
}

/** Fourth-order high-pass energy measures the upper register without FFT bin leakage. */
function upperEnergy(x: Float64Array): number {
  const filtered = x.slice()
  biquad(filtered, 'highpass', 3000, Math.SQRT1_2, SR)
  biquad(filtered, 'highpass', 3000, Math.SQRT1_2, SR)
  return rmsAt(filtered, 0.35, 0.75) ** 2
}

it('breath raises the noise floor between harmonics', () => {
  for (const [name, voice] of Object.entries(FLUTES)) {
    const dry = render(voice, 72, 1, 1, { ...steady, breath: 0 })
    const airy = render(voice, 72, 1, 1, { ...steady, breath: 0.8 })
    expect(noiseFloor(airy, mtof(72)), name).toBeGreaterThan(20 * noiseFloor(dry, mtof(72)))
  }
})

it('shakuhachi retains the recorded sustained breath level', () => {
  // Commons CC0 A4: the same 0.35 s Hann measurement is 1.646e-6. This actual tone
  // is cleaner than Iowa's flute; forcing four times its noise would falsify the source.
  const shakuhachi = render(FLUTES.shakuhachi, 69, 1, 0.6, steady)
  const ratio = noiseFloor(shakuhachi, 440) / 1.646e-6
  expect(ratio).toBeGreaterThan(0.5)
  expect(ratio).toBeLessThan(2)
})

it('dizi has more energy above 3 kHz than flute', () => {
  const flute = render(FLUTES.flute, 78, 1, 1, steady)
  const dizi = render(FLUTES.dizi, 78, 1, 1, steady)
  expect(upperEnergy(dizi)).toBeGreaterThan(3 * upperEnergy(flute))
})

it('raising dizi buzz strengthens the odd membrane harmonics', () => {
  const clear = render(FLUTES.dizi, 72, 1, 1, { ...steady, breath: 0, buzz: 0 })
  const buzzing = render(FLUTES.dizi, 72, 1, 1, { ...steady, breath: 0, buzz: 1 })
  const oddPower = (x: Float64Array) =>
    [3, 5, 7, 9].reduce((sum, k) => sum + powerAt(x, k * mtof(72)), 0) / powerAt(x, mtof(72))
  expect(oddPower(buzzing)).toBeGreaterThan(8 * oddPower(clear))
})

it('flute chiff adds air to the onset without changing the held tone', () => {
  const gentle = render(FLUTES.flute, 72, 1, 1, { ...steady, chiff: 0 })
  const tongued = render(FLUTES.flute, 72, 1, 1, { ...steady, chiff: 1 })
  const difference = tongued.map((v, i) => v - gentle[i]!)
  expect(rmsAt(difference, 0, 0.1)).toBeGreaterThan(0.005)
  expect(rmsAt(difference, 0.6, 0.8)).toBeLessThan(0.001)
})

it('ney follows the recorded even and odd harmonic balance', () => {
  // avnonsen CC0, 15.0–15.72 s: demodulated 0.2–0.6 s harmonic levels re fundamental.
  const x = render(FLUTES.ney, 60, 1, 0.6, { ...steady, breath: 0 })
  const f = mtof(60)
  for (const [k, db] of [
    [2, -6.1],
    [3, -21.7],
  ] as const) {
    const actual = 10 * Math.log10(powerAt(x, k * f) / powerAt(x, f))
    expect(Math.abs(actual - db), `harmonic ${k}`).toBeLessThan(3)
  }
})

it('quena follows the recorded harmonic balance in both registers', () => {
  // MarleneAyni CC0 G4/C6: measured 0.2–0.6 s second and third harmonics, dB re fundamental.
  for (const [midi, second, third] of [
    [67, -14.5, -20.7],
    [84, -10.8, -15.9],
  ] as const) {
    const x = render(FLUTES.quena, midi, 1, 0.6, { ...steady, breath: 0 })
    const f = mtof(midi)
    for (const [k, db] of [
      [2, second],
      [3, third],
    ] as const) {
      const actual = 10 * Math.log10(powerAt(x, k * f) / powerAt(x, f))
      expect(Math.abs(actual - db), `MIDI ${midi}, harmonic ${k}`).toBeLessThan(3)
    }
  }
})

it('flute vibrato enters after the attack and varies the sustained pitch', () => {
  const straight = render(FLUTES.flute, 72, 1.6, 1, { breath: 0, chiff: 0, vibratoDepth: 0 })
  const vibrating = render(FLUTES.flute, 72, 1.6, 1, { breath: 0, chiff: 0, vibratoDepth: 30 })
  expect(vibrating.subarray(0, Math.round(0.1 * SR))).toEqual(
    straight.subarray(0, Math.round(0.1 * SR)),
  )
  const errors = [0.8, 0.85, 0.9, 0.95].map((t) =>
    cents(pitchOf(vibrating.subarray(Math.round(t * SR)), mtof(72)), mtof(72)),
  )
  expect(Math.max(...errors) - Math.min(...errors)).toBeGreaterThan(20)
})

it('attack and release controls change the sounding envelope', () => {
  for (const [name, voice] of Object.entries(FLUTES)) {
    const short = render(voice, 72, 0.5, 1, { ...steady, attack: 0.01, release: 0.05 })
    const long = render(voice, 72, 0.5, 1, { ...steady, attack: 0.3, release: 0.4 })
    expect(rmsAt(long, 0.01, 0.05), name).toBeLessThan(0.4 * rmsAt(short, 0.01, 0.05))
    expect(Math.abs(long.length - short.length - 0.35 * SR), name).toBeLessThanOrEqual(1)
    expect(rmsAt(long, 0.6, 0.7), name).toBeGreaterThan(0.02)
    expect(peak(long.subarray(long.length - 88)), name).toBeLessThan(0.01)
  }
})

it('flutes retain headroom at parameter limits across their range', () => {
  for (const [name, voice] of Object.entries(FLUTES)) {
    for (const edge of ['min', 'max'] as const) {
      const parameters = Object.fromEntries(
        Object.entries(voice.params).map(([key, spec]) => [key, spec[edge]]),
      )
      const [low, high] = voice.range
      for (const midi of [low, Math.round((low + high) / 2), high]) {
        const x = render(voice, midi, 0.8, 1, parameters)
        expect(x.every(Number.isFinite), `${name} ${edge} MIDI ${midi}`).toBe(true)
        expect(peak(x), `${name} ${edge} MIDI ${midi}`).toBeLessThanOrEqual(1)
      }
    }
  }
})

it('flute decodes its fitted data and renders deterministically', () => {
  expect(FLUTES.flute.data).toEqual(['flute.bin', 'flute-straight.bin'])
  let size = 0
  for (const file of FLUTES.flute.data) {
    const bytes = readFileSync(new URL(`../../models/${file}`, import.meta.url))
    size += bytes.byteLength
    const model = decodeModel(bytes)
    expect(model.kind).toBe('sustained')
    expect(model.notes.length).toBeGreaterThan(10)
    expect(new Set(model.notes.map((note) => note.velocity)).size).toBe(3)
  }
  expect(size).toBeLessThanOrEqual(50 * 1024)
  for (const embouchure of [0, 0.5, 1]) {
    for (const midi of [60, 72, 84, 96]) {
      const a = render(FLUTES.flute, midi, 0.8, 0.6, { embouchure })
      const b = render(FLUTES.flute, midi, 0.8, 0.6, { embouchure })
      expect(a.every((value, i) => value === b[i])).toBe(true)
      expect(a.every(Number.isFinite)).toBe(true)
    }
  }
})

it('flute embouchure selects the two measured tone colours', () => {
  const focused = render(FLUTES.flute, 89, 1, 0.6, { ...steady, breath: 0, embouchure: 0 })
  const projecting = render(FLUTES.flute, 89, 1, 0.6, { ...steady, breath: 0, embouchure: 1 })
  expect(powerAt(projecting, 2 * mtof(89))).toBeGreaterThan(10 * powerAt(focused, 2 * mtof(89)))
  const middle = render(FLUTES.flute, 89, 1, 0.6, { ...steady, breath: 0, embouchure: 0.5 })
  expect(powerAt(middle, 2 * mtof(89))).toBeGreaterThan(powerAt(focused, 2 * mtof(89)))
  expect(powerAt(middle, 2 * mtof(89))).toBeLessThan(powerAt(projecting, 2 * mtof(89)))
})

it.each(['dizi', 'shakuhachi', 'quena', 'ney'] as const)(
  '%s decodes its fitted data and renders deterministically',
  (name) => {
    const voice = FLUTES[name]
    expect(voice.source).toMatch(/CC0/)
    expect(voice.data).toEqual([`flutes-${name}.bin`])
    const bytes = readFileSync(new URL(`../../models/flutes-${name}.bin`, import.meta.url))
    expect(bytes.byteLength).toBeLessThanOrEqual(50 * 1024)
    const model = decodeModel(bytes)
    expect(model.kind).toBe('sustained')
    expect(model.notes.length).toBeGreaterThanOrEqual(name === 'shakuhachi' ? 1 : 5)
    expect(new Set(model.notes.map((note) => note.velocity)).size).toBe(1)
    expect(model.notes.every((note) => note.partials.length > 0)).toBe(true)
    for (const midi of voice.range) {
      const parameters = { breath: 0.4, vibratoDepth: 25 }
      const a = render(voice, midi, 0.7, 0.6, parameters, 31)
      const b = render(voice, midi, 0.7, 0.6, parameters, 31)
      const otherBreath = render(voice, midi, 0.7, 0.6, parameters, 32)
      expect(a.every((value, i) => value === b[i])).toBe(true)
      expect(a.every(Number.isFinite)).toBe(true)
      expect(a.some((value, i) => value !== otherBreath[i])).toBe(true)
    }
  },
)

it('shakuhachi pitch motion follows the depth and delay controls', () => {
  const straight = render(FLUTES.shakuhachi, 69, 1.6, 1, { breath: 0, vibratoDepth: 0 })
  const expressive = render(FLUTES.shakuhachi, 69, 1.6, 1, {
    breath: 0,
    vibratoDepth: 35,
    vibratoDelay: 0.5,
  })
  const early = cents(pitchOf(expressive.subarray(Math.round(0.1 * SR)), 440), 440)
  expect(early).toBeLessThan(-10)
  expect(Math.abs(cents(pitchOf(straight.subarray(Math.round(0.1 * SR)), 440), 440))).toBeLessThan(
    2,
  )
  const moving = [0.8, 0.9, 1, 1.1].map((t) =>
    cents(pitchOf(expressive.subarray(Math.round(t * SR)), 440), 440),
  )
  expect(Math.max(...moving) - Math.min(...moving)).toBeGreaterThan(20)
})
