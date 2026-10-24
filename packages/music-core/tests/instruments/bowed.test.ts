// SPDX-License-Identifier: Apache-2.0
/** Bowed-string tuning, sustain, and audible character. */
import { expect, it } from 'vitest'
import { BOWED } from '../../src/synth/instruments/bowed'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { cents, checkFamily, pitchOf, render, rms, rmsAt } from './family'

const SR = 44_100
const steadyPitch = { vibratoDepth: 0, glide: 0 }
const names = ['violin', 'cello', 'erhu', 'fiddle']

checkFamily('bowed', BOWED, {
  budget: 40,
  sustained: names,
  pitchParams: Object.fromEntries(names.map((name) => [name, steadyPitch])),
})

/** Energy ratio after an actual highpass, measured after the bow settles. */
function brightness(x: Float64Array, cutoff = 2000) {
  const high = x.slice()
  biquad(high, 'highpass', cutoff, Math.SQRT1_2, SR)
  return rmsAt(high, 0.3, 0.8) / rmsAt(x, 0.3, 0.8)
}

it('bowed strings expose exactly the four playable presets', () => {
  expect(Object.keys(BOWED)).toEqual(names)
  expect(Object.values(BOWED).map((voice) => [voice.group, voice.range])).toEqual([
    ['bowed', [55, 103]],
    ['bowed', [36, 76]],
    ['bowed', [55, 91]],
    ['bowed', [55, 96]],
  ])
})

it('vibrato changes pitch by more than five cents between two 50 ms windows', () => {
  for (const voice of Object.values(BOWED)) {
    const x = render(voice, 69, 1, 1, {
      vibratoDepth: 65,
      vibratoRate: 5,
      vibratoDelay: 0,
      glide: 0,
      noise: 0,
    })
    const at = (from: number) => pitchOf(x.subarray(from * SR, (from + 0.05) * SR), 440)
    expect(Math.abs(cents(at(0.22), at(0.32)))).toBeGreaterThan(5)
  }
})

it('cello is darker than violin at the same pitch', () => {
  const cello = render(BOWED.cello, 67, 1, 1, steadyPitch)
  const violin = render(BOWED.violin, 67, 1, 1, steadyPitch)
  expect(brightness(cello)).toBeLessThan(0.75 * brightness(violin))
})

it('the bow attack has more noise in the first 60 ms than later', () => {
  for (const voice of Object.values(BOWED)) {
    const noisy = render(voice, 69, 1, 1, steadyPitch)
    const quiet = render(voice, 69, 1, 1, { ...steadyPitch, noise: 0 })
    const bow = noisy.map((sample, i) => sample - quiet[i]!)
    expect(rmsAt(bow, 0, 0.06)).toBeGreaterThan(2 * rmsAt(bow, 0.3, 0.36))
  }
})

it('fiddle has a brighter spectrum, quicker attack, and more bow noise than violin', () => {
  const fiddle = render(BOWED.fiddle, 69, 1, 1, steadyPitch)
  const violin = render(BOWED.violin, 69, 1, 1, steadyPitch)
  expect(brightness(fiddle)).toBeGreaterThan(1.15 * brightness(violin))
  expect(rmsAt(fiddle, 0, 0.02) / rmsAt(fiddle, 0.3, 0.5)).toBeGreaterThan(
    rmsAt(violin, 0, 0.02) / rmsAt(violin, 0.3, 0.5),
  )
  const scratch = (name: 'violin' | 'fiddle', x: Float64Array) => {
    const quiet = render(BOWED[name], 69, 1, 1, { ...steadyPitch, noise: 0 })
    return rmsAt(
      x.map((sample, i) => sample - quiet[i]!),
      0.3,
      0.5,
    )
  }
  expect(scratch('fiddle', fiddle)).toBeGreaterThan(1.5 * scratch('violin', violin))
})

it('erhu slides upward and settles within 80 ms', () => {
  const x = render(BOWED.erhu, 69, 1, 1, { vibratoDepth: 0, noise: 0, glide: 70 })
  const at = (from: number, length: number) =>
    pitchOf(x.subarray(Math.round(from * SR), Math.round((from + length) * SR)), 440)
  expect(cents(at(0.005, 0.04), 440)).toBeLessThan(-10)
  expect(Math.abs(cents(at(0.08, 0.1), 440))).toBeLessThan(3)
})

it('erhu emphasizes its nasal formant between one and one and a half kHz', () => {
  const nasal = render(BOWED.erhu, 55, 1, 1, { ...steadyPitch, noise: 0 })
  const violin = render(BOWED.violin, 55, 1, 1, { ...steadyPitch, noise: 0 })
  const formant = (x: Float64Array) => {
    const band = x.slice()
    biquad(band, 'bandpass', 1250, 3, SR)
    return rmsAt(band, 0.3, 0.8) / rmsAt(x, 0.3, 0.8)
  }
  expect(formant(nasal)).toBeGreaterThan(1.5 * formant(violin))
})

it('bow pressure adds upper harmonics without applying velocity twice', () => {
  for (const voice of Object.values(BOWED)) {
    const hard = render(voice, 69, 1, 1, { ...steadyPitch, noise: 0 })
    const soft = render(voice, 69, 1, 0.25, { ...steadyPitch, noise: 0 })
    expect(brightness(hard)).toBeGreaterThan(brightness(soft))
    expect(rmsAt(soft, 0.3, 0.5) / rmsAt(hard, 0.3, 0.5)).toBeGreaterThan(0.15)
  }
})

it('bowed strings keep every semitone in tune without vibrato or glide', () => {
  for (const [name, voice] of Object.entries(BOWED)) {
    let worst = 0
    for (let midi = voice.range[0]; midi <= voice.range[1]; midi++) {
      const x = render(voice, midi, 0.48, 1, steadyPitch)
      const error = Math.abs(
        cents(pitchOf(x.subarray(Math.round(0.3 * SR)), mtof(midi)), mtof(midi)),
      )
      worst = Math.max(worst, error)
      expect(error, `${name} MIDI ${midi}`).toBeLessThan(10)
    }
    console.log(`${name}: worst pitch error ${worst.toFixed(2)} cents over every semitone`)
  }
})

it('bowed controls stay finite and release fully at their range limits', () => {
  for (const voice of Object.values(BOWED)) {
    for (const edge of ['min', 'max'] as const) {
      const params = Object.fromEntries(
        Object.entries(voice.params).map(([key, spec]) => [key, spec[edge]]),
      )
      const x = render(voice, voice.range[edge === 'min' ? 0 : 1], 0.15, 1, params)
      expect(x.every(Number.isFinite)).toBe(true)
      expect(Math.abs(x[0]!)).toBeLessThan(0.02)
      expect(Math.abs(x[x.length - 1]!)).toBeLessThan(0.002)
      expect(rms(x)).toBeGreaterThan(0)
    }
  }
})

it('erhu body resonance near 600 Hz stands above its 1 kHz dip', () => {
  const x = render(BOWED.erhu, 62, 1, 1, { ...steadyPitch, noise: 0 })
  const band = (hz: number) => {
    const y = x.slice()
    biquad(y, 'bandpass', hz, 4, SR)
    return rmsAt(y, 0.3, 0.8)
  }
  // D4's second harmonic (587 Hz) against its third (880 Hz) and fourth (1175 Hz) sides of the dip
  expect(band(587)).toBeGreaterThan(2 * band(1000))
})
