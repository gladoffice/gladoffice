// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { checkScore, newScore } from '../src'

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
