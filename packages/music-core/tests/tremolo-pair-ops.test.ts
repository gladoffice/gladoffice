// SPDX-License-Identifier: Apache-2.0
// format-ops.md, setBar: every op ends with a score that opens, a two-note tremolo's too
import { describe, expect, it } from 'vitest'
import type { MusicDoc, NoteEvent } from '../src'
import { rejected, sample, undoable } from './helpers'

const note = (base: 2 | 4, pitch: number, trem?: NoteEvent['trem']): NoteEvent => ({
  pitch,
  dur: { base },
  ...(trem ? { trem: { ...trem } } : {}),
})
const pair = { marks: 3, pair: true } as const
const at = { section: 'a', bar: 1 }
const notesAt = (doc: MusicDoc) => doc.sections.find((s) => s.id === 'a')!.bars[0]!.notes
/** Section a's bar 1 holds `events` in the melody. */
function score(events: NoteEvent[]): MusicDoc {
  const doc = sample()
  notesAt(doc).melody = events
  return doc
}
const trems = (doc: MusicDoc) => notesAt(doc).melody!.map((e) => e.trem)

describe('music ops and two-note tremolos', () => {
  // `undoable` reads each result back as a file
  it.each([
    ['deleting the second note', [{ op: 'deleteNote', ...at, note: 2 }]],
    ['cutting the second note', [{ op: 'deleteNotes', ...at, note: 2, toNote: 2 }]],
    ['a rest for the second note', [{ op: 'setNote', ...at, note: 2, pitch: null }]],
    ['a shorter first note', [{ op: 'setNote', ...at, note: 1, dur: '4' }]],
    ['a longer first note', [{ op: 'setNote', ...at, note: 1, dur: '1' }]],
    ['a rest between', [{ op: 'insertNote', ...at, note: 2, pitch: null, dur: '4' }]],
    ['2/4 time', [{ op: 'setGlobal', timeSig: [2, 4] }]],
    ['a bar in 2/4', [{ op: 'setBar', ...at, timeSig: [2, 4] }]],
  ])('music ops %s leaves a one-note tremolo and a score that opens', (_, ops) => {
    const doc = undoable(score([note(2, 72, pair), note(2, 76)]), ops)
    expect(trems(doc)[0]).toEqual({ marks: 3 })
  })

  it('music ops keep a two-note tremolo whose notes stay together', () => {
    const doc = score([note(2, 72, pair), note(2, 76)])
    expect(trems(undoable(doc, [{ op: 'setNote', ...at, note: 2, pitch: 79 }]))).toEqual([
      pair,
      undefined,
    ])
    // the second note shortened: a rest follows it, not the first
    expect(trems(undoable(doc, [{ op: 'setNote', ...at, note: 2, dur: '4' }]))[0]).toEqual(pair)
  })

  it('music ops setNote with a null pitch takes off all that only a note carries', () => {
    const held = { trem: { marks: 3 }, orn: { type: 'trill' }, lyric: [{ text: 'la' }], vel: 90 }
    const doc = score([{ ...note(2, 72), ...held } as NoteEvent, note(2, 76)])
    const rest = undoable(doc, [{ op: 'setNote', ...at, note: 1, pitch: null }])
    expect(notesAt(rest).melody![0]).toEqual({ pitch: null, dur: { base: 2 } })
  })

  it('music ops a two-note tremolo never takes the first note of the next one', () => {
    const doc = score([note(4, 72, pair), note(4, 76), note(4, 72, pair), note(4, 76)])
    const cut = undoable(doc, [{ op: 'setNote', ...at, note: 1, dur: '2' }])
    expect(trems(cut)).toEqual([{ marks: 3 }, pair, undefined])
  })

  it('music ops setExpression refuses a two-note tremolo with no note after it', () => {
    const doc = score([note(2, 72), note(2, 76)])
    const failure = rejected(doc, [{ op: 'setExpression', ...at, note: 2, trem: pair }])
    expect(failure.reason).toBe('op_rejected')
    expect(failure.error).toContain('two-note tremolo')
    const set = undoable(doc, [{ op: 'setExpression', ...at, note: 1, trem: pair }])
    expect(trems(set)[0]).toEqual(pair)
  })
})
