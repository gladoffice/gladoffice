// SPDX-License-Identifier: Apache-2.0
/** Objective checks for the Asian plucked strings and their playing techniques. */
import { expect, it } from 'vitest'
import { dataOf } from '../../src/synth/data'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { ASIA, type AsianBody } from '../../src/synth/instruments/asia'
import { decodeModel } from '../../src/synth/spectral/format'
import { biquad, type Voice } from '../../src/synth/instruments/voice'
import { cents, checkFamily, peak, pitchOf, render, rmsAt } from './family'

loadDataFromDisk()

it('short reference cuts do not prematurely silence a held Asian pluck', () => {
  for (const [name, midi] of [
    ['koto', 76],
    ['pipa', 64],
  ] as const) {
    const note = render(ASIA[name], midi, 1.5, 0.6)
    expect(rmsAt(note, 0.65, 0.75), name).toBeGreaterThan(0.0002)
    expect(rmsAt(note, 0.65, 0.75), name).toBeLessThan(rmsAt(note, 0.05, 0.15))
  }
})

it.each(['koto', 'guzheng', 'pipa'] as const)(
  '%s decodes its recording fit and renders deterministically',
  (name) => {
    const voice: Voice = ASIA[name]
    expect(voice.source).toContain('Freesound CC0')
    const file = `body-${name}.json`
    expect(voice.data).toEqual([file, `asia-${name}.bin`])
    const bytes = dataOf(file)
    const partials = dataOf(`asia-${name}.bin`)
    expect(bytes.length + partials.length).toBeLessThan(50_000)
    const body = JSON.parse(new TextDecoder().decode(bytes)) as AsianBody
    expect(body.modes.every((row) => row.length === 3 && row.every(Number.isFinite))).toBe(true)
    expect(body.decay.every((row) => row.length === 2 && row.every(Number.isFinite))).toBe(true)
    const model = decodeModel(partials)
    expect(model.kind).toBe('decaying')
    expect(model.notes.length).toBeGreaterThanOrEqual(5)
    expect(model.notes.every((note) => note.partials.length > 0)).toBe(true)
    expect(
      model.notes.flatMap((note) => note.noise).every((env) => env.every(Number.isFinite)),
    ).toBe(true)
    const first = render(voice, 64, 1, 0.6)
    expect(first).toEqual(render(voice, 64, 1, 0.6))
    expect(rmsAt(first, 0.03, 0.2)).toBeGreaterThan(0.01)
  },
)

it('Asian pluck position changes the harmonic balance without moving the string pitch', () => {
  for (const name of ['koto', 'guzheng', 'pipa'] as const) {
    const bridge = render(ASIA[name], 64, 1, 0.6, { pluckPosition: 0.06 })
    const centre = render(ASIA[name], 64, 1, 0.6, { pluckPosition: 0.35 })
    expect(bridge).not.toEqual(centre)
    for (const x of [bridge, centre])
      expect(Math.abs(cents(pitchOf(x.subarray(2646), 329.628), 329.628))).toBeLessThan(10)
  }
})

it('Asian plucks change their body colour without moving the string pitch', () => {
  for (const name of ['koto', 'guzheng', 'pipa'] as const) {
    const dry = render(ASIA[name], 64, 1, 1, { body: 0 })
    const resonant = render(ASIA[name], 64, 1, 1, { body: 1 })
    expect(resonant).not.toEqual(dry)
    expect(Math.abs(cents(pitchOf(resonant.subarray(2646), 329.628), 329.628))).toBeLessThan(10)
  }
})

it('pipa wheel strokes vary with the event seed and remain repeatable', () => {
  const params = { tremolo: 1, tremoloRate: 14 }
  const first = render(ASIA.pipa, 67, 1.5, 0.6, params, 17)
  expect(first).toEqual(render(ASIA.pipa, 67, 1.5, 0.6, params, 17))
  expect(first).not.toEqual(render(ASIA.pipa, 67, 1.5, 0.6, params, 18))
  expect(rmsAt(first, 1, 1.3)).toBeGreaterThan(0.01)
})

checkFamily('asia', ASIA, { budget: 35 })

it('sitar buzz adds energy above 3 kHz', () => {
  const quiet = render(ASIA.sitar, 60, 1, 1, { buzz: 0, sympathetic: 0, drone: 0 })
  const buzzing = render(ASIA.sitar, 60, 1, 1, { buzz: 1, sympathetic: 0, drone: 0 })
  biquad(quiet, 'highpass', 3000, Math.SQRT1_2, 44_100)
  biquad(buzzing, 'highpass', 3000, Math.SQRT1_2, 44_100)
  expect(rmsAt(buzzing, 0.04, 0.4)).toBeGreaterThan(1.8 * rmsAt(quiet, 0.04, 0.4))
})

it('sitar sympathetic strings keep ringing after the main string is damped', () => {
  const dry = render(ASIA.sitar, 60, 0.15, 1, { release: 0.08, sympathetic: 0, drone: 0 })
  const ringing = render(ASIA.sitar, 60, 0.15, 1, { release: 0.08, sympathetic: 0.6, drone: 0 })
  expect(rmsAt(ringing, 0.3, 0.5)).toBeGreaterThan(0.003)
  expect(rmsAt(ringing, 0.3, 0.5)).toBeGreaterThan(4 * rmsAt(dry, 0.3, 0.5))
})

it('guzheng sustains longer than koto', () => {
  const koto = render(ASIA.koto, 67, 2)
  const guzheng = render(ASIA.guzheng, 67, 2)
  const remaining = (x: Float64Array) => rmsAt(x, 1, 1.2) / rmsAt(x, 0.05, 0.25)
  expect(remaining(guzheng)).toBeGreaterThan(1.4 * remaining(koto))
})

it('pipa tremolo repeats plucks while the key is held and stops on release', () => {
  const single = render(ASIA.pipa, 67, 2, 1, { tremolo: 0 })
  const rolling = render(ASIA.pipa, 67, 2, 1, { tremolo: 1, tremoloRate: 12 })
  expect(rmsAt(rolling, 0.7, 0.9)).toBeGreaterThan(3 * rmsAt(single, 0.7, 0.9))
  expect(rmsAt(rolling, 1.5, 1.7)).toBeGreaterThan(0.01)
  expect(peak(rolling.subarray(rolling.length - 88))).toBeLessThan(0.03)
})

it('asia parameters produce finite signals at both ends of their ranges', () => {
  for (const [name, voice] of Object.entries(ASIA) as [string, Voice][]) {
    for (const [parameter, spec] of Object.entries(voice.params)) {
      for (const value of [spec.min, spec.max]) {
        const x = render(voice, Math.round((voice.range[0] + voice.range[1]) / 2), 0.4, 1, {
          [parameter]: value,
        })
        expect(x.every(Number.isFinite), `${name} ${parameter}=${value}`).toBe(true)
        expect(peak(x), `${name} ${parameter}=${value}`).toBeLessThanOrEqual(1)
        expect(Math.abs(x[x.length - 1]!), `${name} ${parameter}=${value}`).toBeLessThan(0.002)
      }
    }
  }
})

it('sitar partials below 2 kHz outlast those above 5 kHz', () => {
  const x = render(ASIA.sitar, 60, 2, 1, { sympathetic: 0, drone: 0 })
  const band = (kind: 'lowpass' | 'highpass', hz: number) => {
    const y = x.slice()
    biquad(y, kind, hz, Math.SQRT1_2, 44_100)
    biquad(y, kind, hz, Math.SQRT1_2, 44_100)
    return rmsAt(y, 0.8, 1) / rmsAt(y, 0.02, 0.1)
  }
  expect(band('lowpass', 2000)).toBeGreaterThan(3 * band('highpass', 5000))
})
