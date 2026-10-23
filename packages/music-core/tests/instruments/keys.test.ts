// SPDX-License-Identifier: Apache-2.0
/** Character checks for keys and mallets (docs/spec/music.md, Instrument families). */
import { expect, it } from 'vitest'
import { KEYS } from '../../src/synth/instruments/keys'
import { mtof, type Voice } from '../../src/synth/instruments/voice'
import { cents, checkFamily, peak, pitchOf, render, rms, rmsAt } from './family'

const SR = 44_100

checkFamily('keys', KEYS, { budget: 30 })

/** Hann-windowed projection onto one frequency, with no FFT bin rounding. */
function amplitude(x: Float64Array, hz: number, from = 0.01, to = 0.15) {
  const start = Math.round(from * SR)
  const end = Math.min(x.length, Math.round(to * SR))
  let re = 0
  let im = 0
  let weight = 0
  for (let i = start; i < end; i++) {
    const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i - start)) / (end - start))
    re += w * x[i]! * Math.cos((2 * Math.PI * hz * i) / SR)
    im += w * x[i]! * Math.sin((2 * Math.PI * hz * i) / SR)
    weight += w
  }
  return (2 * Math.hypot(re, im)) / weight
}

it('vibraphone tremolo modulates the level at tremoloRate', () => {
  for (const rate of [3, 5.5, 9]) {
    const dry = render(KEYS.vibraphone, 69, 2, 1, { tremolo: 0 })
    const wet = render(KEYS.vibraphone, 69, 2, 1, { tremolo: 0.8, tremoloRate: rate })
    const envelope = new Float64Array(180)
    for (let i = 0; i < envelope.length; i++) {
      const from = 0.1 + i / 100
      envelope[i] = rmsAt(wet, from, from + 0.01) / rmsAt(dry, from, from + 0.01)
    }
    const maxima: number[] = []
    for (let i = 1; i < envelope.length - 1; i++)
      if (envelope[i]! > envelope[i - 1]! && envelope[i]! >= envelope[i + 1]!) maxima.push(i)
    const measured = ((maxima.length - 1) * 100) / (maxima.at(-1)! - maxima[0]!)
    expect(measured).toBeCloseTo(rate, 0)
    expect(Math.max(...envelope) - Math.min(...envelope)).toBeGreaterThan(0.7)
  }
})

it('marimba decays faster than vibraphone', () => {
  const marimba = render(KEYS.marimba, 69, 2)
  const vibraphone = render(KEYS.vibraphone, 69, 2, 1, { tremolo: 0 })
  const remaining = (x: Float64Array) => rmsAt(x, 1, 1.2) / rmsAt(x, 0.05, 0.25)
  expect(remaining(marimba)).toBeLessThan(remaining(vibraphone) * 0.5)
})

it('xylophone is brighter than marimba', () => {
  const f = mtof(72)
  const xylo = render(KEYS.xylophone, 72)
  const marimba = render(KEYS.marimba, 72)
  const xyloOvertone = amplitude(xylo, 3 * f) / amplitude(xylo, f)
  const marimbaOvertone = amplitude(marimba, 4 * f) / amplitude(marimba, f)
  expect(xyloOvertone).toBeGreaterThan(2 * marimbaOvertone)
  expect(amplitude(xylo, 3 * f)).toBeGreaterThan(10 * amplitude(xylo, 4 * f))
})

it('marimba treble bars decay faster and a harder mallet adds the fourth partial', () => {
  const low = render(KEYS.marimba, 45, 2)
  const high = render(KEYS.marimba, 84, 2)
  expect(rmsAt(high, 0.7, 0.9) / rmsAt(high, 0.05, 0.2)).toBeLessThan(
    rmsAt(low, 0.7, 0.9) / rmsAt(low, 0.05, 0.2),
  )
  const soft = render(KEYS.marimba, 69, 1, 0.25)
  const hard = render(KEYS.marimba, 69)
  expect(amplitude(hard, 1760) / amplitude(hard, 440)).toBeGreaterThan(
    2 * (amplitude(soft, 1760) / amplitude(soft, 440)),
  )
})

it('harpsichord coupler adds an octave string with little velocity sensitivity', () => {
  const plain = render(KEYS.harpsichord, 57, 1, 1, { coupler: 0 })
  const coupled = render(KEYS.harpsichord, 57, 1, 1, { coupler: 0.5 })
  expect(amplitude(coupled, 440)).toBeGreaterThan(1.3 * amplitude(plain, 440))
  const soft = render(KEYS.harpsichord, 57, 1, 0.25)
  const hard = render(KEYS.harpsichord, 57)
  const difference = soft.map((v, i) => 4 * v - hard[i]!)
  expect(rms(difference)).toBeLessThan(rms(hard) * 0.05)
})

it('celesta, musicBox and glockenspiel retain their distinct plate and tine modes', () => {
  const celesta = render(KEYS.celesta, 72)
  const box = render(KEYS.musicBox, 72)
  const f = mtof(72)
  expect(amplitude(celesta, 4 * f)).toBeGreaterThan(amplitude(celesta, 5.4 * f) * 10)
  expect(amplitude(box, 5.4 * f)).toBeGreaterThan(amplitude(box, 4 * f) * 10)
  const glock = render(KEYS.glockenspiel, 79)
  expect(amplitude(glock, 2.76 * mtof(79))).toBeGreaterThan(0.01)
  expect(amplitude(box, 5.4 * f) / amplitude(box, f)).toBeGreaterThan(
    amplitude(celesta, 4 * f) / amplitude(celesta, f),
  )
})

it('releasing a key damps every instrument and long holds stop within ten seconds', () => {
  for (const [name, voice] of Object.entries(KEYS)) {
    const mid = Math.round((voice.range[0] + voice.range[1]) / 2)
    const short = render(voice, mid, 0.15)
    const held = render(voice, mid, 2)
    expect(rmsAt(short, 0.3, 0.4), name).toBeLessThan(rmsAt(held, 0.3, 0.4) * 0.4)
    const defaults = Object.fromEntries(
      Object.entries(voice.params).map(([k, s]) => [k, s.default]),
    )
    expect(voice.seconds(defaults, 100), name).toBeLessThan(10)
    const maxDuration = {
      ...defaults,
      decay: voice.params.decay.max,
      release: voice.params.release.max,
    }
    expect(voice.seconds(maxDuration, 100), name).toBeLessThan(10)
  }
})

it('every playable semitone remains in tune with finite output and a silent tail', () => {
  for (const [name, voice] of Object.entries(KEYS)) {
    let worst = 0
    for (let midi = voice.range[0]; midi <= voice.range[1]; midi++) {
      const x = render(voice, midi, 0.5)
      const error = Math.abs(
        cents(pitchOf(x.subarray(Math.round(0.06 * SR)), mtof(midi)), mtof(midi)),
      )
      worst = Math.max(worst, error)
      expect(error, `${name} MIDI ${midi}`).toBeLessThan(10)
      expect(peak(x), `${name} MIDI ${midi}`).toBeLessThanOrEqual(1)
      expect(
        peak(x.subarray(x.length - Math.round(0.002 * SR))),
        `${name} MIDI ${midi} tail`,
      ).toBeLessThan(0.03)
    }
    console.log(`${name}: worst pitch error ${worst.toFixed(2)} cents across every semitone`)
  }
})

it('parameter endpoints produce finite bounded notes without clicks', () => {
  for (const [name, voice] of Object.entries(KEYS) as [string, Voice][]) {
    const mid = Math.round((voice.range[0] + voice.range[1]) / 2)
    for (const [param, spec] of Object.entries(voice.params)) {
      for (const value of [spec.min, spec.max]) {
        const x = render(voice, mid, 0.2, 1, { [param]: value })
        expect(x.every(Number.isFinite), `${name} ${param}=${value}`).toBe(true)
        expect.soft(peak(x), `${name} ${param}=${value}`).toBeLessThanOrEqual(1)
        expect(Math.abs(x[0]!)).toBe(0)
        expect(Math.abs(x.at(-1)!)).toBeLessThan(0.002)
      }
    }
  }
})

it('tine modes above Nyquist are omitted instead of aliasing into the treble', () => {
  for (const voice of [KEYS.musicBox, KEYS.glockenspiel]) {
    const f = mtof(108)
    const x = render(voice, 108, 1, 1, { noise: 0 })
    for (const ratio of [5.4, 8.9])
      expect(amplitude(x, SR - ratio * f, 0.02, 0.2)).toBeLessThan(0.0001)
  }
})
