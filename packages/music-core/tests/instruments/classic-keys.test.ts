// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { defaultParams, parseMusicFile, serializeText, checkScore } from '../../src'
import { CLASSIC_KEYS, classicModel } from '../../src/synth/instruments'
import { renderVoice } from '../../src/synth/voice-render'
import { loadDataFromDisk } from '../../src/synth/data-disk'
import { dataFilesFor } from '../../src/synth/load-data'
import { dataOf } from '../../src/synth/data'
import { longSpectrum } from '../../tools/analyze/spectral-partials'
import { mtof } from '../../src/synth/instruments/voice'
import { mulberry32 } from '../../src/synth/prng'
import { sample } from '../helpers'
import { checkFamily, render, rmsAt } from './family'

loadDataFromDisk()
checkFamily('classic keys', CLASSIC_KEYS, {
  budget: 40,
  sustained: ['organ'],
  pitchParams: { organ: { d16: 0, d513: 0, d8: 8, d4: 0, d223: 0 } },
  // Tube modes have no common period. Their measured ratios are checked below.
  pitchNotes: { bell: [] },
})

const oldParams = {
  epiano: { index: 1.6, indexDecay: 4, decay: 1.4, release: 0.35, tine: 0.06 },
  organ: {
    d16: 8,
    d513: 8,
    d8: 8,
    d4: 0,
    d223: 0,
    d2: 0,
    d135: 0,
    d113: 0,
    d1: 0,
    attack: 0.01,
    release: 0.08,
  },
  bell: { ratio: 3.5, index: 4, indexDecay: 2, decay: 1.5, release: 1 },
}

it('old classic keyboard parameters still parse and render', () => {
  for (const preset of ['epiano', 'organ', 'bell'] as const) {
    const doc = sample()
    doc.tracks[0]!.instrument = { preset, params: oldParams[preset] }
    const parsed = parseMusicFile(serializeText(doc))
    expect(parsed.tracks[0]!.instrument.params).toEqual(oldParams[preset])
    expect(checkScore(parsed).filter((v) => v.code === 'param-range')).toEqual([])
    const audio = renderVoice(
      preset,
      parsed.tracks[0]!.instrument.params,
      [60],
      0.5,
      0.8,
      44100,
      mulberry32(1),
    )
    expect(audio.every(Number.isFinite)).toBe(true)
    expect(audio.some((v) => Math.abs(v) > 0.01)).toBe(true)
    expect(dataFilesFor(parsed)).toEqual(
      expect.arrayContaining('data' in CLASSIC_KEYS[preset] ? CLASSIC_KEYS[preset].data : []),
    )
  }
})

for (const preset of ['organ', 'bell'] as const) {
  it(`${preset} model data decodes and renders deterministically`, () => {
    expect(dataOf(`classic-${preset}.json`).byteLength).toBeLessThanOrEqual(50000)
    const model = classicModel(preset)
    expect(model.version).toBe(1)
    expect(model.notes.length).toBeGreaterThan(4)
    for (const note of model.notes)
      for (const mode of note.modes) {
        expect(mode.ratio).toBeGreaterThan(0)
        expect(mode.env.length).toBe(model.grid.length)
        expect(mode.env.every(Number.isFinite)).toBe(true)
      }
    const a = render(CLASSIC_KEYS[preset], 65)
    expect(render(CLASSIC_KEYS[preset], 65)).toEqual(a)
  })
}

it('electric piano velocity adds pickup bark and the tine control adds a bell attack', () => {
  const soft = render(CLASSIC_KEYS.epiano, 60, 1, 0.3)
  const hard = render(CLASSIC_KEYS.epiano, 60, 1, 1)
  let aa = 0,
    bb = 0,
    ab = 0
  for (let i = 0; i < 4410; i++) {
    aa += soft[i]! ** 2
    bb += hard[i]! ** 2
    ab += soft[i]! * hard[i]!
  }
  expect(ab / Math.sqrt(aa * bb)).toBeLessThan(0.98)
  const plain = render(CLASSIC_KEYS.epiano, 60, 1, 1, { tine: 0 })
  const bright = render(CLASSIC_KEYS.epiano, 60, 1, 1, { tine: 1 })
  expect(rmsAt(bright, 0.005, 0.08)).toBeGreaterThan(rmsAt(plain, 0.005, 0.08))
})

it('organ drawbars select their own ranks and zero drawbars are silent', () => {
  const zero = Object.fromEntries(
    Object.keys(oldParams.organ)
      .filter((k) => k.startsWith('d'))
      .map((k) => [k, 0]),
  )
  expect(render(CLASSIC_KEYS.organ, 60, 1, 1, zero).every((v) => v === 0)).toBe(true)
  const amplitude = (x: Float64Array, hz: number) => {
    let re = 0,
      im = 0
    for (let i = 8820; i < 22050; i++) {
      re += x[i]! * Math.cos((2 * Math.PI * hz * i) / 44100)
      im += x[i]! * Math.sin((2 * Math.PI * hz * i) / 44100)
    }
    return Math.hypot(re, im)
  }
  for (const [name, ratio] of [
    ['d16', 0.5],
    ['d513', 1.5],
    ['d8', 1],
    ['d4', 2],
    ['d223', 3],
    ['d2', 4],
    ['d135', 5],
    ['d113', 6],
    ['d1', 8],
  ] as const) {
    const x = render(CLASSIC_KEYS.organ, 60, 1, 1, { ...zero, [name]: 8 })
    expect(amplitude(x, 261.625565 * ratio), name).toBeGreaterThan(
      5 * amplitude(x, 261.625565 * ratio * 1.07),
    )
  }
  const top = render(CLASSIC_KEYS.organ, 96, 1, 1, { ...zero, d1: 8 })
  expect(amplitude(top, mtof(108))).toBeGreaterThan(20 * amplitude(top, mtof(132)))
})

it('tubular bell modes keep their measured frequency ratios', () => {
  const model = classicModel('bell')
  expect(
    model.notes.every((n) => n.modes.some((m) => Math.abs(m.ratio - Math.round(m.ratio)) > 0.1)),
  ).toBe(true)
  for (const midi of [60, 66, 76]) {
    const x = render(CLASSIC_KEYS.bell, midi, 2)
    expect(rmsAt(x, 0.02, 0.2)).toBeGreaterThan(0.04)
    const note = model.notes.find((n) => n.midi === midi && n.velocity === 1)!
    const loudest = [...note.modes]
      .sort((a, b) => Math.max(...b.env) - Math.max(...a.env))
      .slice(0, 3)
    const size = 1 << 17
    const spectrum = longSpectrum(x, 4410, 44100, size)
    for (const mode of loudest) {
      const hz = mode.ratio * mtof(midi)
      const bin = Math.round((hz * size) / 44100)
      let peak = bin
      for (let k = bin - 6; k <= bin + 6; k++) if (spectrum[k]! > spectrum[peak]!) peak = k
      expect(Math.abs((peak * 44100) / size - hz), `MIDI ${midi}, mode ${mode.ratio}`).toBeLessThan(
        1,
      )
    }
  }
})

it('every bell tube rings a harmonic of its note loudest', () => {
  for (const { midi, velocity, modes } of classicModel('bell').notes) {
    const { ratio } = modes.reduce((a, b) => (Math.max(...b.env) > Math.max(...a.env) ? b : a))
    const cents = 1200 * Math.log2(ratio / Math.max(1, Math.round(ratio)))
    expect(ratio, `MIDI ${midi}, velocity ${velocity}`).toBeGreaterThan(1.9)
    expect(Math.abs(cents), `MIDI ${midi}, velocity ${velocity}`).toBeLessThan(50)
  }
})

it('classic keyboard controls remain audible', () => {
  for (const preset of ['epiano', 'organ', 'bell'] as const) {
    const defaults = defaultParams(preset)
    const base = render(CLASSIC_KEYS[preset], 60, 0.4)
    for (const [name, spec] of Object.entries(CLASSIC_KEYS[preset].params)) {
      const value = defaults[name] === spec.max ? spec.min : spec.max
      const changed = render(CLASSIC_KEYS[preset], 60, 0.4, 1, { [name]: value })
      expect(
        changed.length !== base.length || changed.some((v, i) => Math.abs(v - base[i]!) > 1e-6),
        `${preset}.${name}`,
      ).toBe(true)
    }
  }
})
