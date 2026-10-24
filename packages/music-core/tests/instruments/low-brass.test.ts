// SPDX-License-Identifier: Apache-2.0
/** Low brass controls and reference-derived models (docs/spec/music-low-brass.md). */
import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { registerData } from '../../src/synth/data'
import { LOW_BRASS } from '../../src/synth/instruments/low-brass'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { decodeModel } from '../../src/synth/spectral/format'
import { cents, checkFamily, peak, pitchOf, render, rmsAt } from './family'

for (const preset of ['trombone', 'tuba']) {
  const file = `${preset}.bin`
  registerData(file, readFileSync(new URL(`../../models/${file}`, import.meta.url)))
}

checkFamily('low-brass', LOW_BRASS, {
  budget: 40,
  sustained: ['trombone', 'tuba'],
  pitchParams: { trombone: { vibratoDepth: 0 }, tuba: { vibratoDepth: 0 } },
})

/** Relative energy above 1 kHz, without velocity's output gain. */
function brilliance(x: Float64Array) {
  const high = x.slice()
  biquad(high, 'highpass', 1000, Math.SQRT1_2, 44_100)
  return rmsAt(high, 0.25, 0.6) / rmsAt(x, 0.25, 0.6)
}

for (const preset of ['trombone', 'tuba'] as const) {
  it(`${preset} loads a compact sustained model and renders it deterministically`, () => {
    const bytes = readFileSync(new URL(`../../models/${preset}.bin`, import.meta.url))
    const model = decodeModel(bytes)
    expect(bytes.length).toBeLessThanOrEqual(50_000)
    expect(model.kind).toBe('sustained')
    expect(new Set(model.notes.map((note) => note.velocity))).toEqual(new Set([0.3, 0.6, 1]))
    expect(model.notes.every((note) => note.partials.length > 0 && note.sustain >= 0)).toBe(true)
    const voice = LOW_BRASS[preset]
    expect(voice.data).toEqual([`${preset}.bin`])
    expect(voice.author).toBe('GPT 6 Astra xhigh')
    const a = render(voice, 48, 0.5, 0.6, {}, 21)
    const b = render(voice, 48, 0.5, 0.6, {}, 21)
    expect(a.every((v, i) => v === b[i])).toBe(true)
    expect(rmsAt(a, 0.2, 0.4)).toBeGreaterThan(0.01)
  })

  it(`${preset} brightness and velocity change its brass spectrum`, () => {
    const voice = LOW_BRASS[preset]
    expect(brilliance(render(voice, 48, 1, 1))).toBeGreaterThan(
      1.2 * brilliance(render(voice, 48, 1, 0.3)),
    )
    expect(brilliance(render(voice, 48, 1, 0.6, { brightness: 1 }))).toBeGreaterThan(
      1.2 * brilliance(render(voice, 48, 1, 0.6, { brightness: 0 })),
    )
  })

  it(`${preset} attack and release controls change the audible articulation`, () => {
    const voice = LOW_BRASS[preset]
    const fast = render(voice, 48, 1, 0.6, { attack: 0.02 })
    const slow = render(voice, 48, 1, 0.6, { attack: 0.4 })
    expect(rmsAt(slow, 0.01, 0.06)).toBeLessThan(0.8 * rmsAt(fast, 0.01, 0.06))
    const short = render(voice, 48, 0.4, 0.6, { release: 0.05 })
    const long = render(voice, 48, 0.4, 0.6, { release: 0.6 })
    expect(rmsAt(long, 0.46, 0.5)).toBeGreaterThan(2 * rmsAt(short, 0.46, 0.5))
  })

  it(`${preset} vibrato depth and rate change the held pitch`, () => {
    const voice = LOW_BRASS[preset]
    const pitches = (depth: number, rate: number) => {
      const x = render(voice, 60, 1.5, 0.6, { vibratoDepth: depth, vibratoRate: rate })
      return [0.55, 0.65, 0.75, 0.85, 0.95, 1.05].map((t) =>
        cents(pitchOf(x.subarray(Math.round(t * 44_100)), mtof(60)), mtof(60)),
      )
    }
    const plain = pitches(0, 5)
    const slow = pitches(25, 3)
    const fast = pitches(25, 7)
    expect(Math.max(...plain) - Math.min(...plain)).toBeLessThan(10)
    expect(Math.max(...slow) - Math.min(...slow)).toBeGreaterThan(20)
    expect(slow.some((v, i) => Math.abs(v - fast[i]!) > 10)).toBe(true)
  })

  it(`${preset} controls remain finite and click-free at their limits`, () => {
    const voice = LOW_BRASS[preset]
    for (const [param, spec] of Object.entries(voice.params))
      for (const value of [spec.min, spec.max]) {
        const x = render(voice, voice.range[0], 0.15, 1, { [param]: value })
        expect(x.every(Number.isFinite), `${param}: ${value}`).toBe(true)
        expect(peak(x), `${param}: ${value}`).toBeLessThanOrEqual(1)
        expect(Math.abs(x[0]!)).toBe(0)
        expect(Math.abs(x[x.length - 1]!)).toBe(0)
      }
  })
}

it('tuba has procedural vibrato off by default', () => {
  expect(LOW_BRASS.tuba.params.vibratoDepth!.default).toBe(0)
  const plain = render(LOW_BRASS.tuba, 48, 1, 0.6, { vibratoDepth: 0 })
  expect(render(LOW_BRASS.tuba, 48, 1, 0.6).every((v, i) => v === plain[i])).toBe(true)
})
