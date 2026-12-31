// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { arrange, newScore, secondsAt } from '../src'
import { atSpeed, possibleSpeed } from '../src/practice'
import { undoable } from './helpers'

it('half speed doubles every time through tempo changes and ramps, pitches unchanged', () => {
  const doc = undoable(newScore(), [
    { op: 'setBarNotes', section: 'a', bar: 1, notes: 'C4/4 E4/4 G4/2' },
    { op: 'setBar', section: 'a', bar: 2, tempo: 140 },
    { op: 'setBar', section: 'a', bar: 3, ramp: { bpm: 70, bars: 2 } },
  ])
  const [full, half] = [arrange(doc), arrange(atSpeed(doc, 0.5))]
  expect(half.totalBeats).toBe(full.totalBeats)
  for (let beat = 0; beat <= full.totalBeats; beat += 0.5)
    expect(secondsAt(half, beat)).toBeCloseTo(2 * secondsAt(full, beat), 9)
  expect(half.tracks).toEqual(full.tracks)
})

it('a tempo that would fall too low holds the whole song at the speed it allows', () => {
  const doc = newScore()
  doc.sections[0]!.bars[1]!.tempo = 16
  expect(possibleSpeed(newScore(), 0.5)).toBe(0.5)
  expect(possibleSpeed(doc, 0.5)).toBe(0.625)
  expect(possibleSpeed(doc, 0.8)).toBe(0.8)
  // a section that is not played holds nothing back
  doc.sections.push({ ...structuredClone(doc.sections[0]!), id: 'spare' })
  delete doc.sections[0]!.bars[1]!.tempo
  expect(possibleSpeed(doc, 0.5)).toBe(0.5)
})
