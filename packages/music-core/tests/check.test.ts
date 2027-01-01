// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { checkScore, newScore, type InstrumentPreset } from '../src'

it('music check exposes structured issue values, ranges and locations', () => {
  const doc = newScore()
  doc.global.bpm = 0
  doc.global.key = 'unknown'
  doc.form = []
  doc.sections[0]!.bars[0] = {
    notes: { melody: [{ pitch: 10, dur: { base: 4 } }] },
    chords: [{ beat: 2, symbol: 'Zz' }],
  }
  doc.tracks[0]!.instrument.params.index = 100
  doc.tracks[0]!.mix.pan = 2
  doc.master.reverb.wet = 3
  doc.master.gainDb = 100
  const issues = checkScore(doc)
  expect(issues).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        code: 'bar-underfull',
        section: 'a',
        bar: 1,
        track: 'melody',
        value: 4,
        max: 16,
      }),
      expect.objectContaining({
        code: 'out-of-range',
        section: 'a',
        bar: 1,
        note: 1,
        track: 'melody',
        value: 10,
        min: 21,
        max: 108,
        preset: 'epiano',
      }),
      expect.objectContaining({
        code: 'unknown-chord',
        section: 'a',
        bar: 1,
        beat: 2,
        value: 'Zz',
      }),
      expect.objectContaining({ code: 'unknown-key', value: 'unknown' }),
      expect.objectContaining({ code: 'empty-form' }),
      expect.objectContaining({ code: 'param-range', scope: 'tempo', value: 0, min: 20, max: 300 }),
      expect.objectContaining({
        code: 'param-range',
        track: 'melody',
        scope: 'instrument',
        parameter: 'index',
        value: 100,
        min: 0,
        max: 8,
      }),
      expect.objectContaining({
        code: 'param-range',
        track: 'melody',
        scope: 'mix',
        parameter: 'pan',
        value: 2,
        min: -1,
        max: 1,
      }),
      expect.objectContaining({
        code: 'param-range',
        scope: 'reverb',
        parameter: 'wet',
        value: 3,
        min: 0,
        max: 2,
      }),
      expect.objectContaining({
        code: 'param-range',
        scope: 'master',
        parameter: 'gainDb',
        value: 100,
      }),
    ]),
  )
  expect(issues.every((issue) => typeof issue.message === 'string')).toBe(true)
})

it('music check judges a part that borrows a sound by the range of its own instrument', () => {
  const ranges = (name: string, preset: InstrumentPreset, pitch: number) => {
    const doc = newScore()
    const [track] = doc.tracks
    track!.name = name
    track!.instrument = { preset, params: {} }
    doc.sections[0]!.bars[0] = { notes: { melody: [{ pitch, dur: { base: 1 } }] } }
    return checkScore(doc).filter((i) => i.code === 'out-of-range')
  }
  // B♭1 is the bassoon's lowest note, far below the clarinet that plays it
  for (const name of ['Bassoon', 'Bassoon 2', 'Bassoon I, II'])
    expect(ranges(name, 'clarinet', 34)).toEqual([])
  expect(ranges('Contrabassoon', 'clarinet', 22)).toEqual([])
  expect(ranges('Piccolo', 'dizi', 107)).toEqual([])
  expect(ranges('English horn', 'frenchHorn', 81)).toEqual([])
  expect(ranges('Left hand', 'choir', 31)).toEqual([])
  // outside its own instrument it is still an issue, under the part's name
  expect(ranges('Bassoon 2', 'clarinet', 90)).toEqual([
    expect.objectContaining({
      value: 90,
      min: 34,
      max: 77,
      message: "pitch 90 is outside Bassoon 2's range 34-77",
    }),
  ])
  expect(ranges('Bassoon 2', 'clarinet', 90)[0]!.preset).toBeUndefined()
  expect(ranges('Bass clarinet', 'clarinet', 108)).toHaveLength(1)
  // a name that is no instrument we know keeps the range of its sound
  expect(ranges('Basso', 'choir', 30)[0]).toMatchObject({ min: 40, max: 84, preset: 'choir' })
  expect(ranges('Left hand', 'harpsichord', 10)).toHaveLength(1)
})
