// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { FLUTES } from '../../src/synth/instruments/flutes'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { cents, checkFamily, peak, pitchOf, render, rmsAt } from './family'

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

it('shakuhachi is breathier than flute by default', () => {
  const flute = render(FLUTES.flute, 72, 1, 1, steady)
  const shakuhachi = render(FLUTES.shakuhachi, 72, 1, 1, steady)
  expect(noiseFloor(shakuhachi, mtof(72))).toBeGreaterThan(4 * noiseFloor(flute, mtof(72)))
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

it('ney has weaker even harmonics than odd harmonics', () => {
  const x = render(FLUTES.ney, 67, 1, 1, { ...steady, breath: 0 })
  const f = mtof(67)
  expect(powerAt(x, 2 * f) + powerAt(x, 4 * f)).toBeLessThan(0.1 * powerAt(x, 3 * f))
})

it('quena becomes brighter in its upper register', () => {
  const overtones = (midi: number) => {
    const x = render(FLUTES.quena, midi, 1, 1, { ...steady, breath: 0 })
    const f = mtof(midi)
    return [2, 3, 4, 5].reduce((sum, k) => sum + powerAt(x, k * f), 0) / powerAt(x, f)
  }
  expect(overtones(84)).toBeGreaterThan(2 * overtones(60))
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
