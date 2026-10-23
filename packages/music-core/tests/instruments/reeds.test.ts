// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { REEDS } from '../../src/synth/instruments/reeds'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { cents, checkFamily, pitchOf, render, rms, rmsAt } from './family'

checkFamily('reeds', REEDS, {
  budget: 30,
  sustained: ['accordion', 'bandoneon', 'bagpipe'],
  pitchParams: { bagpipe: { drone: 0 } },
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

it('bandoneon has a darker reed spectrum than accordion', () => {
  const accordion = render(REEDS.accordion, 60, 1.5)
  const bandoneon = render(REEDS.bandoneon, 60, 1.5)
  const brightness = (x: Float64Array) => filteredLevel(x, 'highpass', 2000) / rmsAt(x, 0.3, 1.3)
  expect(brightness(bandoneon)).toBeLessThan(brightness(accordion) * 0.7)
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
