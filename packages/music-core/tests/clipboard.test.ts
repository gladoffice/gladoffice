// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  CLIP_FORMAT,
  clipFromMusicXml,
  clipToMusicXml,
  copySelection,
  deleteSelectionOp,
  newScore,
  parseClip,
  type MusicDoc,
} from '../src'
import { rejected, undoable } from './helpers'

const notes = (doc: MusicDoc, bar: number, track = 'melody', section = 0) =>
  (doc.sections[section]!.bars[bar - 1]!.notes[track] ?? []).map((e) => [
    e.pitch,
    e.dur.base,
    e.dur.dots ?? 0,
    e.tie ?? false,
  ])

/** C4 D4 E4 F4 | G4/2 A4/2 | four bars of rests after */
function tune(): MusicDoc {
  return undoable(newScore(), [
    ...['C4', 'D4', 'E4', 'F4'].map((pitch, i) => ({
      op: 'set_note',
      section: 'a',
      bar: 1,
      note: i + 1,
      pitch,
      dur: '4',
    })),
    { op: 'set_note', section: 'a', bar: 2, note: 1, pitch: 'G4', dur: '2' },
    { op: 'set_note', section: 'a', bar: 2, note: 2, pitch: 'A4', dur: '2' },
    { op: 'add_track', name: 'Second' },
    { op: 'set_note', section: 'a', bar: 1, note: 1, track: 'second', pitch: 'C3' },
  ])
}

describe('music clipboard', () => {
  it('music clipboard copies a notes range across bars and pastes it over another bar', () => {
    const doc = tune()
    // E4 F4 | G4/2: copied from bar 1 note 3 to bar 2 note 1
    const clip = copySelection(doc, {
      kind: 'notes',
      section: 'a',
      bar: 1,
      note: 3,
      toBar: 2,
      toNote: 1,
    })
    expect(clip).toEqual({
      format: CLIP_FORMAT,
      version: 1,
      kind: 'notes',
      events: [
        { pitch: 64, dur: { base: 4 } },
        { pitch: 65, dur: { base: 4 } },
        { pitch: 67, dur: { base: 2 } },
      ],
    })
    // pasted at bar 3 beat 4: E4 fills it, F4 and G4 go on in bar 4
    const pasted = undoable(doc, [
      { op: 'set_note', section: 'a', bar: 3, note: 1, pitch: 'B3', dur: '2.' },
      { op: 'paste', section: 'a', bar: 3, note: 2, clip },
    ])
    expect(notes(pasted, 3)).toEqual([
      [59, 2, 1, false],
      [64, 4, 0, false],
    ])
    expect(notes(pasted, 4)).toEqual([
      [65, 4, 0, false],
      [67, 2, 0, false],
      [null, 4, 0, false],
    ])
    // a note across the bar line is split and tied
    const across = undoable(doc, [
      {
        op: 'paste',
        section: 'a',
        bar: 3,
        note: 1,
        clip: {
          ...clip,
          events: [
            { pitch: 72, dur: { base: 4 } },
            { pitch: 74, dur: { base: 1 } },
          ],
        },
      },
    ])
    expect(notes(across, 3)).toEqual([
      [72, 4, 0, false],
      [74, 2, 1, true],
    ])
    expect(notes(across, 4)).toEqual([
      [74, 4, 0, false],
      [null, 2, 1, false],
    ])
    // what passes the section's end is cut
    const cut = undoable(doc, [
      {
        op: 'paste',
        section: 'a',
        bar: 4,
        note: 1,
        clip: {
          ...clip,
          events: [
            { pitch: 72, dur: { base: 1 } },
            { pitch: 74, dur: { base: 1 } },
          ],
        },
      },
    ])
    expect(notes(cut, 4)).toEqual([[72, 1, 0, false]])
  })

  it('music clipboard insert pushes later notes and cuts at the bar line', () => {
    const doc = tune()
    const clip = copySelection(doc, { kind: 'notes', section: 'a', bar: 2, note: 1 })
    const inserted = undoable(doc, [
      { op: 'paste', section: 'a', bar: 1, note: 2, mode: 'insert', clip },
    ])
    // C4 G4/2 A4/2 D4 … : A4 keeps the quarter that fits
    expect(notes(inserted, 1)).toEqual([
      [60, 4, 0, false],
      [67, 2, 0, false],
      [69, 4, 0, false],
    ])
    expect(notes(inserted, 2)).toEqual(notes(doc, 2))
  })

  it('music clipboard copies whole bars across tracks and pastes or inserts them', () => {
    const doc = undoable(tune(), [{ op: 'set_chord', section: 'a', bar: 2, beat: 3, symbol: 'Dm' }])
    const clip = copySelection(doc, { kind: 'bars', section: 'a', bar: 1, toBar: 2 })
    expect(clip.kind).toBe('bars')
    if (clip.kind !== 'bars') return
    expect(clip.tracks).toEqual([
      { name: 'Melody', preset: 'epiano' },
      { name: 'Second', preset: 'epiano' },
    ])
    expect(clip.bars[1]!.chords).toEqual([
      { beat: 1, symbol: 'Am' },
      { beat: 3, symbol: 'Dm' },
    ])
    const over = undoable(doc, [{ op: 'paste', section: 'a', bar: 3, clip }])
    expect(notes(over, 3)).toEqual(notes(doc, 1))
    expect(notes(over, 3, 'second')).toEqual(notes(doc, 1, 'second'))
    expect(over.sections[0]!.bars[3]!.chords).toEqual(clip.bars[1]!.chords)
    const inserted = undoable(doc, [{ op: 'paste', section: 'a', bar: 1, mode: 'insert', clip }])
    expect(inserted.sections[0]!.bars).toHaveLength(6)
    expect(notes(inserted, 3)).toEqual(notes(doc, 1))
    // one track of the clip into another track; into a 3/4 bar it is cut
    const one = copySelection(doc, {
      kind: 'bars',
      section: 'a',
      bar: 1,
      tracks: ['melody'],
      chords: false,
    })
    const moved = undoable(doc, [
      { op: 'set_bar', section: 'a', bar: 4, timeSig: [3, 4] },
      { op: 'paste', section: 'a', bar: 4, track: 'second', clip: one },
    ])
    expect(notes(moved, 4, 'second')).toEqual(notes(doc, 1).slice(0, 3))
    expect(moved.sections[0]!.bars[3]!.chords).toEqual(doc.sections[0]!.bars[3]!.chords)
    // more clip tracks than notes tracks after the target: the rest is left out
    const summary = undoable(doc, [{ op: 'paste', section: 'a', bar: 3, track: 'second', clip }])
    expect(notes(summary, 3, 'second')).toEqual(notes(doc, 1))
  })

  it('music clipboard cut is a copy and a delete in one undoable batch', () => {
    const doc = tune()
    const selection = { kind: 'notes', section: 'a', bar: 1, note: 2, toNote: 3 } as const
    const clip = copySelection(doc, selection)
    const cut = undoable(doc, [deleteSelectionOp(selection)])
    expect(notes(cut, 1)).toEqual([
      [60, 4, 0, false],
      [null, 4, 0, false],
      [null, 4, 0, false],
      [65, 4, 0, false],
    ])
    const pasted = undoable(cut, [{ op: 'paste', section: 'a', bar: 3, clip }])
    expect(notes(pasted, 3).slice(0, 2)).toEqual([
      [62, 4, 0, false],
      [64, 4, 0, false],
    ])
    const bars = { kind: 'bars', section: 'a', bar: 1, toBar: 2 } as const
    expect(deleteSelectionOp(bars)).toEqual({
      op: 'clear_bars',
      section: 'a',
      bar: 1,
      toBar: 2,
      chords: true,
    })
    const cleared = undoable(doc, [deleteSelectionOp(bars)])
    expect(cleared.sections[0]!.bars[0]!.notes).toEqual({})
    expect(cleared.sections[0]!.bars[0]!.chords).toBeUndefined()
    expect(cleared.sections[0]!.bars[2]!.chords).toEqual(doc.sections[0]!.bars[2]!.chords)
  })

  it('music clipboard payload is versioned JSON and rejects other payloads', () => {
    const clip = copySelection(tune(), { kind: 'notes', section: 'a', bar: 1 })
    expect(parseClip(JSON.stringify(clip))).toEqual(clip)
    expect(parseClip(JSON.stringify({ ...clip, version: 2 }))).toBeUndefined()
    expect(parseClip('not json')).toBeUndefined()
    expect(parseClip(JSON.stringify({ ...clip, format: 'other' }))).toBeUndefined()
    expect(
      rejected(tune(), [{ op: 'paste', section: 'a', bar: 1, clip: { ...clip, version: 2 } }])
        .reason,
    ).toBe('op_rejected')
  })

  it('music clipboard writes and reads a MusicXML fragment', () => {
    const doc = tune()
    const clip = copySelection(doc, { kind: 'bars', section: 'a', bar: 1, toBar: 2 })
    const xml = clipToMusicXml(clip)
    expect(xml).toContain('<score-partwise version="4.0">')
    expect(xml.match(/<part id=/g)).toHaveLength(2)
    const back = clipFromMusicXml(xml)
    expect(back.tracks.map((t) => t.name)).toEqual(['Melody', 'Second'])
    expect(back.bars.map((b) => b.notes)).toEqual(
      clip.kind === 'bars' ? clip.bars.map((b) => b.notes) : [],
    )
    expect(back.bars.map((b) => b.chords)).toEqual(
      clip.kind === 'bars' ? clip.bars.map((b) => b.chords) : [],
    )
    // a notes range flows over 4/4 bars
    const range = copySelection(doc, { kind: 'notes', section: 'a', bar: 1, note: 3, toBar: 2 })
    const flowed = clipFromMusicXml(clipToMusicXml(range))
    expect(flowed.bars).toHaveLength(2)
    expect(flowed.bars[0]!.notes[0]!.map((e) => e.pitch)).toEqual([64, 65, 67])
    expect(flowed.bars[1]!.notes[0]!.map((e) => e.pitch)).toEqual([69, null])
  })
})
