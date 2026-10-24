// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { dataOf } from '../../src/synth/data'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import type { PluckedModel } from '../../src/synth/instruments/commuted'
import {
  WORLD,
  WORLD_ENVELOPE_TIMES,
  type MeasuredWorldModel,
} from '../../src/synth/instruments/world'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { cents, checkFamily, peak, pitchOf, render, rms, rmsAt } from './family'

loadDataFromDisk()
checkFamily('world', WORLD, { budget: 30 })

for (const name of ['oud', 'kora', 'charango'] as const) {
  it(`${name} decodes its body model and renders deterministic notes`, () => {
    const voice = WORLD[name]
    const file = `body-world-${name}.json`
    expect('data' in voice && voice.data).toEqual([file])
    const bytes = dataOf(file)
    expect(bytes.byteLength).toBeLessThanOrEqual(50_000)
    const model = JSON.parse(new TextDecoder().decode(bytes)) as PluckedModel
    expect(model.anchors.length).toBeGreaterThan(0)
    expect(model.loop.length).toBe(model.anchors.length)
    expect(model.bands.length).toBe(model.anchors.length)
    expect(model.detail.length).toBeGreaterThan(0)
    for (const row of model.loop) {
      expect(row.every(Number.isFinite)).toBe(true)
      expect(row[1]).toBeGreaterThan(0)
    }
    for (const bands of model.bands) {
      expect(bands).toHaveLength(3)
      for (const dynamic of bands) {
        expect(dynamic).toHaveLength(26)
        expect(dynamic.every(Number.isFinite)).toBe(true)
      }
    }
    for (const midi of voice.range) {
      const first = render(voice, midi, 0.7, 0.6, {}, 83)
      const second = render(voice, midi, 0.7, 0.6, {}, 83)
      expect(first.every((sample, i) => Number.isFinite(sample) && sample === second[i])).toBe(true)
      expect(rms(first)).toBeGreaterThan(0.005)
    }
  })
}

for (const name of ['oud', 'kora'] as const) {
  it(`${name} fitted CC0 registers drive deterministic audible notes`, () => {
    const model = JSON.parse(
      new TextDecoder().decode(dataOf(`body-world-${name}.json`)),
    ) as MeasuredWorldModel
    expect(model.reference.licence).toBe('Creative Commons 0')
    expect(model.reference.pitches.length).toBeGreaterThanOrEqual(3)
    expect(model.envelope.length).toBe(model.anchors.length)
    for (const row of model.envelope) {
      expect(row).toHaveLength(WORLD_ENVELOPE_TIMES.length)
      expect(row.every(Number.isFinite)).toBe(true)
    }
    for (const midi of model.reference.pitches) {
      expect(model.anchors).toContain(midi)
      const first = render(WORLD[name], midi, 0.7, 0.6, {}, 83)
      expect(first).toEqual(render(WORLD[name], midi, 0.7, 0.6, {}, 83))
      expect(rmsAt(first, 0.02, 0.12)).toBeGreaterThan(0.005)
    }
  })
}

function trebleFraction(x: Float64Array): number {
  const attack = x.slice(0, 22_050)
  const energy = rms(attack) ** 2
  biquad(attack, 'highpass', 2000, Math.SQRT1_2, 44_100)
  return rms(attack) ** 2 / energy
}

it('oud is darker than charango at the same pitch', () => {
  for (const midi of [64, 69, 76]) {
    const oud = trebleFraction(render(WORLD.oud, midi))
    const charango = trebleFraction(render(WORLD.charango, midi))
    expect(charango, `MIDI ${midi}`).toBeGreaterThan(oud * 2)
  }
})

it('kora buzz adds upper harmonics to the plucked attack', () => {
  const quiet = render(WORLD.kora, 65, 1, 1, { buzz: 0 })
  const buzzing = render(WORLD.kora, 65, 1, 1, { buzz: 0.5 })
  expect(trebleFraction(buzzing)).toBeGreaterThan(trebleFraction(quiet) * 1.2)
})

it('charango detuned courses create beating in the ringing note', () => {
  const modulation = (detune: number) => {
    const x = render(WORLD.charango, 76, 2, 1, { detune, decay: 5, stroke: 0 })
    const levels = Array.from({ length: 20 }, (_, i) => {
      const t = 0.1 + i * 0.025
      return rmsAt(x, t, t + 0.02) * Math.exp((Math.log(1000) * t) / 5)
    })
    return Math.max(...levels) / Math.min(...levels)
  }
  expect(modulation(12)).toBeGreaterThan(modulation(0) * 1.5)
})

it('world strings stop on release and bound even a very long held note', () => {
  for (const voice of Object.values(WORLD)) {
    const short = render(voice, voice.range[0], 0.08)
    const long = render(voice, voice.range[0], 100)
    expect(short.length).toBeLessThan(long.length)
    expect(peak(short.subarray(short.length - 44))).toBeLessThan(0.01)
    expect(long.length / 44_100).toBeLessThan(10)
    expect(rmsAt(long, long.length / 44_100 - 0.1, long.length / 44_100)).toBeLessThan(
      0.002 * rmsAt(long, 0.02, 0.12),
    )
  }
})

it('world default tuning and levels are measured across the full playable ranges', () => {
  for (const [name, voice] of Object.entries(WORLD)) {
    let worst = 0
    for (let midi = voice.range[0]; midi <= voice.range[1]; midi++) {
      const x = render(voice, midi, 1.5)
      const error = Math.abs(cents(pitchOf(x.subarray(2646), mtof(midi)), mtof(midi)))
      worst = Math.max(worst, error)
      expect(error, `${name} MIDI ${midi}`).toBeLessThan(10)
      expect(peak(x), `${name} MIDI ${midi}`).toBeLessThanOrEqual(1)
    }
    console.log(`${name}: worst pitch error ${worst.toFixed(2)} cents`)
  }
})
