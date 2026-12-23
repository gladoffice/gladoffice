// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { FOLK, type MandolinModel } from '../../src/synth/instruments/folk'
import { dataOf } from '../../src/synth/data'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import type { PluckedModel } from '../../src/synth/instruments/commuted'
import type { Voice } from '../../src/synth/instruments/voice'
import { biquad, mtof } from '../../src/synth/instruments/voice'
import { cents, checkFamily, peak, pitchOf, render, rmsAt } from './family'

loadDataFromDisk()
checkFamily('folk', FOLK, { budget: 30 })

for (const [name, voice] of Object.entries(FOLK) as [string, Voice][]) {
  it(`${name} decodes its body model and renders deterministically`, () => {
    expect(voice.data).toEqual([`body-${name}.json`])
    const bytes = dataOf(voice.data![0]!)
    expect(bytes.length).toBeLessThan(50_000)
    const model: PluckedModel = JSON.parse(new TextDecoder().decode(bytes))
    expect(model.anchors.length).toBeGreaterThan(1)
    expect(model.bands.length).toBe(model.anchors.length)
    expect(
      model.bands.every(
        (a) => a.length === 3 && a.every((d) => d.length === 26 && d.every(Number.isFinite)),
      ),
    ).toBe(true)
    expect(model.detail.every(Number.isFinite)).toBe(true)
    expect(model.loop.every((r) => r.length === 4 && r.every(Number.isFinite))).toBe(true)
    expect(model.loop.every((r) => r[1]! > 0)).toBe(true)
    expect(model.loop.every((r) => r[2]! + r[3]! >= 0)).toBe(true)
    for (const midi of model.anchors) {
      const a = render(voice, midi, 0.4, 0.6)
      const b = render(voice, midi, 0.4, 0.6)
      expect(a.every((v, i) => Number.isFinite(v) && v === b[i])).toBe(true)
      expect(peak(a)).toBeGreaterThan(0.1)
    }
  })
}

it('mandolin loads the eight measured CC0 registers and preserves paired-course shimmer', () => {
  const voice = FOLK.mandolin
  expect(voice.author).toBe('GPT 6.1 Sol xhigh')
  expect(voice.source).toContain('Taku19810729')
  const model: PluckedModel = JSON.parse(new TextDecoder().decode(dataOf('body-mandolin.json')))
  expect(model.anchors).toEqual([60, 62, 64, 65, 67, 69, 71, 72])
  const unison = render(voice, 67, 0.8, 0.6, { detune: 0 })
  const paired = render(voice, 67, 0.8, 0.6, { detune: 12 })
  const again = render(voice, 67, 0.8, 0.6, { detune: 12 })
  expect(paired.every((v, i) => Number.isFinite(v) && v === again[i])).toBe(true)
  const difference = paired.map((v, i) => v - unison[i]!)
  expect(rmsAt(difference, 0.08, 0.4)).toBeGreaterThan(rmsAt(unison, 0.08, 0.4) * 0.1)
  expect(Math.abs(cents(pitchOf(paired.subarray(2646), mtof(67)), mtof(67)))).toBeLessThan(10)
})

it('mandolin body envelopes decode and decay controls the audible ringing', () => {
  const model: MandolinModel = JSON.parse(new TextDecoder().decode(dataOf('body-mandolin.json')))
  expect(model.pickSeconds).toBeGreaterThan(0)
  expect(model.times[0]).toBe(0)
  expect(model.times.every((time, i) => i === 0 || time > model.times[i - 1]!)).toBe(true)
  expect(model.cutoffs.every((hz, i) => hz > (model.cutoffs[i - 1] ?? 0))).toBe(true)
  expect(model.envelopes.length).toBe(model.anchors.length)
  expect(model.envelopes.every((row) => row.length === model.cutoffs.length + 1)).toBe(true)
  expect(
    model.envelopes.every((row) =>
      row.every((band) => band.length === model.times.length && band.every(Number.isFinite)),
    ),
  ).toBe(true)
  const short = render(FOLK.mandolin, 69, 1, 0.6, { decay: 0.5 })
  const long = render(FOLK.mandolin, 69, 1, 0.6, { decay: 2 })
  const tailRatio = (x: Float64Array) => rmsAt(x, 0.3, 0.45) / rmsAt(x, 0.01, 0.06)
  expect(tailRatio(long)).toBeGreaterThan(tailRatio(short) * 1.5)
})

it('mandolin tremolo re-attacks the note within 0.15 seconds', () => {
  const single = render(FOLK.mandolin, 67, 1)
  const tremolo = render(FOLK.mandolin, 67, 1, 1, { tremolo: 1 })
  const before = rmsAt(tremolo, 0.06, 0.08)
  const after = rmsAt(tremolo, 0.09, 0.11)
  expect(after).toBeGreaterThan(before * 1.2)
  expect(after).toBeGreaterThan(rmsAt(single, 0.09, 0.11) * 1.2)
})

it('mandolin tremolo keeps picking while held and stops on release', () => {
  const single = render(FOLK.mandolin, 67, 4)
  const tremolo = render(FOLK.mandolin, 67, 4, 1, { tremolo: 1 })
  expect(tremolo.length).toBeGreaterThan(single.length)
  expect(rmsAt(tremolo, 3.5, 3.9)).toBeGreaterThan(0.04)
  expect(peak(tremolo)).toBeLessThanOrEqual(1)
  expect(peak(tremolo.subarray(tremolo.length - 88))).toBeLessThan(0.03)
})

it('banjo decays faster than harp', () => {
  const tailRatio = (x: Float64Array) => rmsAt(x, 0.7, 0.9) / rmsAt(x, 0.05, 0.2)
  const banjo = tailRatio(render(FOLK.banjo, 60, 2))
  const harp = tailRatio(render(FOLK.harp, 60, 2))
  expect(banjo).toBeLessThan(harp * 0.4)
})

it('banjo upper strings keep decaying during a long hold', () => {
  for (const midi of [59, 61, 63, 67]) {
    const x = render(FOLK.banjo, midi, 4)
    expect(rmsAt(x, 2, 3), `MIDI ${midi}`).toBeLessThan(0.05 * rmsAt(x, 0.05, 0.2))
  }
})

it('harp bass strings ring longer than its treble strings', () => {
  const tailRatio = (midi: number) => {
    const x = render(FOLK.harp, midi, 3)
    return rmsAt(x, 1, 1.2) / rmsAt(x, 0.05, 0.2)
  }
  expect(tailRatio(36)).toBeGreaterThan(tailRatio(84) * 2)
})

it('banjo has a brighter attack than the nylon ukulele', () => {
  const highRatio = (x: Float64Array) => {
    const dry = rmsAt(x, 0.005, 0.08)
    biquad(x, 'highpass', 2000, Math.SQRT1_2, 44100)
    return rmsAt(x, 0.005, 0.08) / dry
  }
  expect(highRatio(render(FOLK.banjo, 67))).toBeGreaterThan(
    highRatio(render(FOLK.ukulele, 67)) * 1.5,
  )
})

it('harp notes are even from string to string and louder with the velocity', () => {
  const levels = [0.4, 0.6, 0.8, 1].map((vel) =>
    Array.from(
      { length: 80 },
      (_, i) => 20 * Math.log10(rmsAt(render(FOLK.harp, 24 + i, 0.4, vel), 0, 0.4)),
    ),
  )
  const uneven: string[] = []
  levels.forEach((row, v) =>
    row.forEach((db, i) => {
      const near = row.slice(Math.max(0, i - 4), i + 5).sort((a, b) => a - b)
      const off = db - near[near.length >> 1]!
      if (Math.abs(off) > 3.5) uneven.push(`${24 + i} ${v}: ${off.toFixed(1)} dB`)
      if (v && db < levels[v - 1]![i]! + 0.5) uneven.push(`${24 + i} ${v}: no louder`)
    }),
  )
  expect(uneven).toEqual([])
})

it('a short harp note starts as loud as a held one', () => {
  const off: string[] = []
  for (const vel of [0.4, 0.7, 1])
    for (let midi = 24; midi <= 103; midi++) {
      const level = (hold: number) => rmsAt(render(FOLK.harp, midi, hold, vel), 0, 0.045)
      const db = 20 * Math.log10(level(0.05) / level(0.4))
      if (Math.abs(db) > 0.5) off.push(`${midi} at ${vel}: ${db.toFixed(1)} dB`)
    }
  expect(off).toEqual([])
})

it('a harp note above the range is no louder than the highest one', () => {
  const level = (midi: number) => rmsAt(render(FOLK.harp, midi, 0.4, 0.7), 0, 0.2)
  expect(level(104)).toBeLessThan(level(103) * 1.1)
  expect(level(110)).toBeLessThan(level(103) * 1.3)
})

it('folk strings stay in tune between the range checkpoints', () => {
  for (const [name, voice] of Object.entries(FOLK)) {
    let worst = 0
    for (let midi = voice.range[0]; midi <= voice.range[1]; midi++) {
      const x = render(voice, midi, 1.5)
      const error = Math.abs(cents(pitchOf(x.subarray(2646), mtof(midi)), mtof(midi)))
      expect(error, `${name} MIDI ${midi}`).toBeLessThan(10)
      worst = Math.max(worst, error)
    }
    console.log(`${name}: worst pitch error ${worst.toFixed(3)} cents across its full range`)
  }
})
