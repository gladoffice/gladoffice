// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { dataOf } from '../../src/synth/data'
import { GUITARS } from '../../src/synth/instruments/guitars'
import { biquad, mtof, type Voice } from '../../src/synth/instruments/voice'
import { cents, checkFamily, peak, pitchOf, render, rmsAt } from './family'

loadDataFromDisk()

checkFamily('guitars', GUITARS, { budget: 30, sustained: ['distortionGuitar'] })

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

it('an accented electric guitar or bass note is not weaker than the same note at velocity 1', () => {
  for (const name of ['cleanGuitar', 'distortionGuitar', 'fingerBass', 'slapBass'] as const) {
    const [low, high] = GUITARS[name].range
    for (let midi = low; midi <= high; midi += 3) {
      const full = rmsAt(render(GUITARS[name], midi, 0.5, 1), 0.02, 0.4)
      for (const velocity of [1.15, 1.3])
        expect(
          rmsAt(render(GUITARS[name], midi, 0.5, velocity), 0.02, 0.4),
          `${name} ${midi} at ${velocity}`,
        ).toBeGreaterThan(full * 0.7)
    }
  }
})

it('increasing distortion drive adds harmonics through the fitted cabinet', () => {
  for (const midi of [52, 64, 76]) {
    const low = render(GUITARS.distortionGuitar, midi, 1, 1, { drive: 1 })
    const high = render(GUITARS.distortionGuitar, midi, 1, 1, { drive: 12 })
    const lowRatio = treble(low, 2000) / rmsAt(low, 0.015, 0.25) ** 2
    const highRatio = treble(high, 2000) / rmsAt(high, 0.015, 0.25) ** 2
    expect(highRatio, `MIDI ${midi}`).toBeGreaterThan(lowRatio * 2)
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
  expect(Math.abs(10 * Math.log10(bridgeRatio / neckRatio))).toBeGreaterThan(1)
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

for (const name of ['cleanGuitar', 'distortionGuitar', 'fingerBass', 'slapBass'] as const) {
  it(`${name} decodes its fitted data and renders deterministically`, () => {
    const voice: Voice = GUITARS[name]
    expect(voice.data).toHaveLength(1)
    const bytes = dataOf(voice.data![0]!)
    expect(bytes.byteLength).toBeLessThanOrEqual(50_000)
    const model = JSON.parse(new TextDecoder().decode(bytes))
    expect(model.notes.length).toBeGreaterThan(0)
    for (const note of model.notes) {
      expect(note.midi).toBeGreaterThanOrEqual(0)
      expect(note.eq).toHaveLength(8)
      expect([...note.eq, ...note.harmonics, ...(note.envelope ?? [])].every(Number.isFinite)).toBe(
        true,
      )
      expect(Object.values(note.params).every((v) => Number.isFinite(v))).toBe(true)
    }
    const pitches = model.notes.flatMap((note: { midi: number }, i: number) =>
      i ? [note.midi, Math.round((note.midi + model.notes[i - 1].midi) / 2)] : [note.midi],
    )
    for (const midi of new Set<number>(pitches)) {
      const a = render(voice, midi, 1, 0.6)
      const b = render(voice, midi, 1, 0.6)
      expect(a.every((v, i) => Number.isFinite(v) && v === b[i])).toBe(true)
      expect(peak(a)).toBeGreaterThan(0.1)
    }
  })
}

it('slapBass fret contact changes the attack and fades with string decay', () => {
  const contact = render(GUITARS.slapBass, 40, 2, 1, { buzz: 0.35 })
  const free = render(GUITARS.slapBass, 40, 2, 1, { buzz: 0 })
  const difference = Float64Array.from(contact, (v, i) => v - free[i]!)
  expect(rmsAt(difference, 0.01, 0.12)).toBeGreaterThan(0.01)
  expect(rmsAt(difference, 1.5, 1.8)).toBeLessThan(rmsAt(difference, 0.01, 0.12) * 0.2)
})
