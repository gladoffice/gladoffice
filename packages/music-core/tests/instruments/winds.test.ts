// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { WINDS } from '../../src/synth/instruments/winds'
import { cents, checkFamily, pitchOf, render, rmsAt } from './family'

checkFamily('winds', WINDS, {
  budget: 30,
  sustained: ['clarinet', 'saxophone', 'harmonica'],
  pitchParams: { clarinet: { vibratoDepth: 0 }, saxophone: { vibratoDepth: 0 } },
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
  const x = render(WINDS.clarinet, 50, 1, 1, { vibratoDepth: 0 })
  expect(harmonicEnergy(x, 3 * mtof(50))).toBeGreaterThan(8 * harmonicEnergy(x, 2 * mtof(50)))
})

it('clarinet upper register has a greater share of even harmonics', () => {
  const evenShare = (midi: number) => {
    const x = render(WINDS.clarinet, midi, 1, 1, { vibratoDepth: 0, breath: 0 })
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

it('harmonica detuned reeds beat while the unison reeds remain steady', () => {
  const variation = (detune: number) => {
    const x = render(WINDS.harmonica, 72, 3, 1, { detune, breath: 0 })
    const levels = Array.from({ length: 24 }, (_, i) => rmsAt(x, 0.4 + i * 0.1, 0.45 + i * 0.1))
    return Math.max(...levels) / Math.min(...levels)
  }
  expect(variation(6)).toBeGreaterThan(1.3)
  expect(variation(0)).toBeLessThan(1.05)
})

it('wind pitch measurements report the worst error across the specified ranges', () => {
  for (const [name, voice] of Object.entries(WINDS)) {
    const [low, high] = voice.range
    const mid = Math.round((low + high) / 2)
    const errors = [low, Math.round((low + mid) / 2), mid, high].map((midi) => {
      const x = render(voice, midi, 1.5, 1, name === 'harmonica' ? {} : { vibratoDepth: 0 })
      return Math.abs(cents(pitchOf(x.subarray(Math.round(0.3 * 44_100)), mtof(midi)), mtof(midi)))
    })
    const worst = Math.max(...errors)
    console.log(`${name}: worst pitch error ${worst.toFixed(2)} cents`)
    expect(worst).toBeLessThan(10)
  }
})
