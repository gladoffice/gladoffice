// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { newScore } from '@gladoffice/music-core'
import {
  rollModel,
  entryAt,
  gridStep,
  resizeBy,
  endWidth,
  reshape,
  inBand,
  snapInBar,
} from '../src/roll/roll'

it('entry snaps down within a bar and stops at the section end', () => {
  const doc = newScore()
  doc.sections.push({ ...doc.sections[0]!, id: 'b' })
  const model = rollModel(doc, 'melody')
  expect(entryAt(model, 767, 64, { base: 4 }, 2)).toEqual({
    op: 'addNotesAt',
    track: 'melody',
    section: 'a',
    voice: 2,
    notes: [{ bar: 4, at: 180, ticks: 12, pitch: 64 }],
  })
  expect(entryAt(model, 776, 60, { base: 32 }, 1)?.notes[0]).toMatchObject({
    bar: 1,
    at: 6,
    ticks: 6,
  })
  expect(entryAt(model, model.total, 60, { base: 4 }, 1)).toBeUndefined()
  expect(gridStep({ base: 64 })).toBe(3)
})

it('only the last third up to six pixels resizes and a grid step remains', () => {
  expect(endWidth(12)).toBe(4)
  expect(endWidth(40)).toBe(6)
  expect(resizeBy(48, -60, 12)).toBe(-36)
  expect(resizeBy(48, 17, 12)).toBe(12)
})

it('a curve point snaps on the grid of its own bar, after a pickup too', () => {
  const doc = newScore()
  const bars = doc.sections[0]!.bars
  bars.length = 2
  bars[0]!.partial = 15
  const model = rollModel(doc, 'melody')
  const start = model.bars[1]!.start
  expect(model.bars[0]!.ticks).toBe(15)
  expect(snapInBar(model, start + 1, 12)).toBe(start)
  expect(snapInBar(model, start + 8, 12)).toBe(start + 12)
  expect(snapInBar(model, 14, 12)).toBe(12)
})

it('the band touches a sustained pitch and stays in its voice', () => {
  const doc = newScore()
  doc.sections[0]!.bars[0]!.notes.melody = [
    { pitch: 60, dur: { base: 2 } },
    { pitch: 62, dur: { base: 2 } },
    { voice: 2, pitch: 61, dur: { base: 1 } },
  ]
  const model = rollModel(doc, 'melody')
  const notes = inBand(model.notes, 60, 130, 60, 62, 1)
  expect(notes.map((n) => n.pitch)).toEqual([60, 62])
  expect(inBand(model.notes, 60, 130, 60, 62, 2).map((n) => n.pitch)).toEqual([61])
  // the edited voice has no note there
  expect(inBand(model.notes, 60, 130, 60, 62, 3).map((n) => n.pitch)).toEqual([60, 62])
  expect(inBand(model.notes, 60, 130, 90, 92, 1)).toEqual([])
  expect(reshape('melody', notes, { moveTicks: 12, semitones: 2 })).toEqual([
    {
      op: 'reshapeNotes',
      section: 'a',
      track: 'melody',
      moveTicks: 12,
      semitones: 2,
      notes: [
        { bar: 1, note: 1, voice: 1, pitch: 60 },
        { bar: 1, note: 2, voice: 1, pitch: 62 },
      ],
    },
  ])
})

it('a dotted thirty-second uses its input length as the grid', () => {
  expect(gridStep({ base: 32, dots: 1 })).toBe(9)
})
