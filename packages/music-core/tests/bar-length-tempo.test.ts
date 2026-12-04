// SPDX-License-Identifier: Apache-2.0
// A bar's new length never leaves a mid-bar tempo past its end; nothing unreadable is
// written (docs/spec/music/format-ops.md, setBar and setGlobal; File format).
import { describe, expect, it } from 'vitest'
import { newScore, parseMusicFile, serialize, serializeReadable } from '../src'
import { rejected, undoable } from './helpers'

const tempo = () =>
  undoable(newScore(), [{ op: 'setBar', section: 'a', bar: 2, tempoAt: [{ at: 144, bpm: 90 }] }])

describe('music bar length and mid-bar tempos', () => {
  it("music ops a bar length change refuses a mid-bar tempo past the bar's new end", () => {
    for (const op of [
      { op: 'setBar', section: 'a', bar: 2, timeSig: [2, 4] },
      { op: 'setBar', section: 'a', bar: 2, partial: 96 },
      { op: 'setGlobal', timeSig: [2, 4] },
    ]) {
      const failure = rejected(tempo(), [op])
      expect(failure.op, JSON.stringify(op)).toBe(op.op)
      expect(failure.error).toContain(
        "A bar 2: the tempo change at tick 144 lies past the bar's new length (96 ticks)",
      )
    }
    // a tempo inside the new length stays where it is
    const early = undoable(newScore(), [
      { op: 'setBar', section: 'a', bar: 2, tempoAt: [{ at: 72, bpm: 90 }] },
      { op: 'setBar', section: 'a', bar: 2, timeSig: [2, 4] },
    ])
    expect(early.sections[0]!.bars[1]!.tempoAt).toEqual([{ at: 72, bpm: 90 }])
  })

  it('serializeReadable refuses a score that would not open', () => {
    const doc = tempo()
    expect(serializeReadable(doc)).toEqual(serialize(doc))
    doc.sections[0]!.bars[1]!.tempoAt = [{ at: 500, bpm: 90 }]
    expect(() => serializeReadable(doc)).toThrow(/tempoAt/)
    // what it refuses is what reading the file refuses
    expect(() => parseMusicFile(serialize(doc))).toThrow(/tempoAt/)
  })
})
