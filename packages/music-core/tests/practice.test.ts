// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { arrange, newScore, secondsAt } from '../src'
import { atSpeed } from '../src/practice'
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
