// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { GUITARS } from '../../src/synth/instruments/guitars'
import { biquad, mtof, type Voice } from '../../src/synth/instruments/voice'
import { cents, checkFamily, peak, pitchOf, render, rmsAt } from './family'

checkFamily('guitars', GUITARS, { budget: 30 })

function treble(x: Float64Array, cutoff: number) {
  const filtered = x.slice()
  biquad(filtered, 'highpass', cutoff, Math.SQRT1_2, 44_100)
  biquad(filtered, 'highpass', cutoff, Math.SQRT1_2, 44_100)
  return rmsAt(filtered, 0.015, 0.25) ** 2
}

it('velocity 1 is brighter than 0.3 for each guitar and bass', () => {
  for (const [name, voice] of Object.entries(GUITARS) as [string, Voice][]) {
    const midi = Math.round((voice.range[0] + voice.range[1]) / 2)
    const cutoff = midi < 50 ? 500 : 1500
    const hard = render(voice, midi, 1, 1)
    const soft = render(voice, midi, 1, 0.3)
    const hardRatio = treble(hard, cutoff) / rmsAt(hard, 0.015, 0.25) ** 2
    const softRatio = treble(soft, cutoff) / rmsAt(soft, 0.015, 0.25) ** 2
    expect(hardRatio, name).toBeGreaterThan(softRatio * 1.15)
  }
})

it('distortionGuitar has more energy above 2 kHz than cleanGuitar', () => {
  for (const midi of [52, 64, 76]) {
    const clean = render(GUITARS.cleanGuitar, midi)
    const distorted = render(GUITARS.distortionGuitar, midi)
    expect(treble(distorted, 2000), `MIDI ${midi}`).toBeGreaterThan(treble(clean, 2000) * 2)
  }
})

it('slapBass is brighter than fingerBass', () => {
  for (const midi of [28, 40, 52, 60]) {
    const slap = render(GUITARS.slapBass, midi)
    const finger = render(GUITARS.fingerBass, midi)
    const slapRatio = treble(slap, 800) / rmsAt(slap, 0.015, 0.25) ** 2
    const fingerRatio = treble(finger, 800) / rmsAt(finger, 0.015, 0.25) ** 2
    expect(slapRatio, `MIDI ${midi}`).toBeGreaterThan(fingerRatio * 2)
  }
})

it('distortion compression keeps the tail stronger than the clean guitar', () => {
  const clean = render(GUITARS.cleanGuitar, 64, 2)
  const distorted = render(GUITARS.distortionGuitar, 64, 2)
  const cleanTail = rmsAt(clean, 1, 1.2) / rmsAt(clean, 0.05, 0.25)
  const distortedTail = rmsAt(distorted, 1, 1.2) / rmsAt(distorted, 0.05, 0.25)
  expect(distortedTail).toBeGreaterThan(cleanTail * 1.2)
})

it('moving the magnetic pickup changes the tone while the string stays in tune', () => {
  const bridge = render(GUITARS.cleanGuitar, 64, 1, 1, { pickupPosition: 0.08 })
  const neck = render(GUITARS.cleanGuitar, 64, 1, 1, { pickupPosition: 0.4 })
  const bridgeRatio = treble(bridge, 1500) / rmsAt(bridge, 0.015, 0.25) ** 2
  const neckRatio = treble(neck, 1500) / rmsAt(neck, 0.015, 0.25) ** 2
  expect(bridgeRatio).toBeGreaterThan(neckRatio * 2)
  for (const x of [bridge, neck]) {
    expect(Math.abs(cents(pitchOf(x.subarray(2646), mtof(64)), mtof(64)))).toBeLessThan(10)
  }
})

it('releasing a guitar or bass damps the string before a held note', () => {
  for (const [name, voice] of Object.entries(GUITARS) as [string, Voice][]) {
    const midi = Math.round((voice.range[0] + voice.range[1]) / 2)
    const short = render(voice, midi, 0.1)
    const held = render(voice, midi, 2)
    expect(short.length, name).toBeLessThan(held.length)
    expect(peak(short.subarray(short.length - 44)), name).toBeLessThan(0.02)
    expect(rmsAt(held, 0.3, 0.5), name).toBeGreaterThan(0.01)
  }
})

it('guitars and basses end within ten seconds even when held', () => {
  for (const voice of Object.values(GUITARS) as Voice[]) {
    const p = Object.fromEntries(Object.entries(voice.params).map(([key, spec]) => [key, spec.max]))
    expect(voice.seconds(p, 60)).toBeLessThan(10)
  }
})

it('guitar and bass tuning stays stable at soft and hard velocities', () => {
  for (const [name, voice] of Object.entries(GUITARS) as [string, Voice][]) {
    const [low, high] = voice.range
    const mid = Math.round((low + high) / 2)
    let worst = 0
    for (const midi of [low, Math.round((low + mid) / 2), mid, high]) {
      for (const velocity of [0.3, 1]) {
        const x = render(voice, midi, 1.5, velocity)
        const error = Math.abs(cents(pitchOf(x.subarray(2646), mtof(midi)), mtof(midi)))
        worst = Math.max(worst, error)
        expect(error, `${name}, MIDI ${midi}, velocity ${velocity}`).toBeLessThan(10)
      }
    }
    console.log(`${name}: worst pitch error ${worst.toFixed(2)} cents`)
  }
})
