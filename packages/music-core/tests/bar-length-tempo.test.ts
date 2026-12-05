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
        "A bar 2: the tempo change on beat 4 would lie past the bar's new length of 2 beats",
      )
    }
    // a tempo inside the new length stays where it is
    const early = undoable(newScore(), [
      { op: 'setBar', section: 'a', bar: 2, tempoAt: [{ at: 72, bpm: 90 }] },
      { op: 'setBar', section: 'a', bar: 2, timeSig: [2, 4] },
    ])
    expect(early.sections[0]!.bars[1]!.tempoAt).toEqual([{ at: 72, bpm: 90 }])
  })

  it("music ops setBar refuses mid-bar tempos out of order or past the bar's end", () => {
    const at = (...ticks: number[]) =>
      rejected(newScore(), [
        { op: 'setBar', section: 'a', bar: 2, tempoAt: ticks.map((t) => ({ at: t, bpm: 90 })) },
      ])
    expect(at(480).error).toContain(
      "A bar 2: a tempo change on beat 11 lies past the bar's end (4 beats)",
    )
    expect(at(192).error).toContain('past the bar')
    expect(at(96, 48).error).toContain('A bar 2: the tempo changes are not in order')
    // set with a new length in the same op: checked against that length
    expect(
      rejected(newScore(), [
        { op: 'setBar', section: 'a', bar: 2, timeSig: [2, 4], tempoAt: [{ at: 120, bpm: 90 }] },
      ]).error,
    ).toContain('past the bar')
  })

  it("music ops setBar takes an empty tempoAt as no mid-bar tempo and refuses more than the file's 64", () => {
    const cleared = undoable(tempo(), [{ op: 'setBar', section: 'a', bar: 2, tempoAt: [] }])
    expect(cleared.sections[0]!.bars[1]!.tempoAt).toBeUndefined()
    const many = Array.from({ length: 65 }, (_, i) => ({ at: i + 1, bpm: 90 }))
    const failure = rejected(newScore(), [{ op: 'setBar', section: 'a', bar: 1, tempoAt: many }])
    expect(failure.error).toMatch(/64/)
    undoable(newScore(), [{ op: 'setBar', section: 'a', bar: 1, tempoAt: many.slice(0, 64) }])
  })

  it('music ops duplicating bars keeps their time signature and key, so the copy opens', () => {
    const doc = undoable(newScore(), [
      { op: 'setBar', section: 'a', bar: 1, tempoAt: [{ at: 144, bpm: 90 }] },
      { op: 'setChord', section: 'a', bar: 1, beat: 3, symbol: 'G' },
      { op: 'setBar', section: 'a', bar: 2, timeSig: [2, 4], key: 'D major' },
    ])
    // undoable reads the result back: before, bar 3 took 2/4 and kept beat 4's tempo
    const copy = undoable(doc, [{ op: 'duplicateBar', section: 'a', bar: 1, toBar: 2 }])
    const bars = copy.sections[0]!.bars
    expect(bars[2]!.timeSig).toEqual([4, 4])
    expect(bars[2]!.key).toBe('C major')
    expect(bars[2]!.tempoAt).toEqual([{ at: 144, bpm: 90 }])
    expect(bars[2]!.chords).toEqual(doc.sections[0]!.bars[0]!.chords)
    expect(bars[3]!.timeSig).toEqual([2, 4])
    // a bar that already has its own marks gains none
    expect(bars[1]).toEqual(bars[3])
  })

  it('music ops refuse any op that leaves a bar the file cannot hold, naming the bar', () => {
    // a score a bug left wrong in memory (no op makes it): the next op is refused
    const doc = newScore()
    doc.sections[0]!.bars[2]!.tempoAt = [{ at: 480, bpm: 90 }]
    expect(rejected(doc, [{ op: 'setMeta', title: 'x' }]).error).toContain(
      "A bar 3: a tempo change on beat 11 lies past the bar's end (4 beats)",
    )
    const chord = newScore()
    chord.sections[0]!.bars[0]!.chords = [{ beat: 5, symbol: 'C' }]
    expect(rejected(chord, [{ op: 'setMeta', title: 'x' }]).error).toContain(
      "A bar 1: the chord on beat 5 lies past the bar's 4 beats",
    )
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
