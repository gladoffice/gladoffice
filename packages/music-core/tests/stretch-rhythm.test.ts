// SPDX-License-Identifier: Apache-2.0
// stretchRhythm: double or halve every note value (docs/spec/music/format-ops.md, Song ops).
import { beforeAll, describe, expect, it } from 'vitest'
import { loadStretchRhythm, newScore, serializeText, type MusicDoc } from '../src'
import { writeEvents } from '../src/file-text'
import { rejected, undoable } from './helpers'

// the engine loads on use, as the editor and the command line load it first
beforeAll(loadStretchRhythm)

/** the starter's four bars (C Am F G) with a melody written from bar 1 */
const score = (notes: string, ops: unknown[] = []): MusicDoc =>
  undoable(newScore(), [{ op: 'setBarNotes', section: 'a', bar: 1, notes }, ...ops])
/** a bar of the melody as the file writes it ('' when the bar has none) */
const line = (doc: MusicDoc, bar: number, track = 'melody') =>
  writeEvents(doc.sections[0]!.bars[bar - 1]!.notes[track] ?? [], 'C major')
const lines = (doc: MusicDoc) => doc.sections[0]!.bars.map((_, b) => line(doc, b + 1))
const chords = (doc: MusicDoc) =>
  doc.sections[0]!.bars.map((b) => (b.chords ?? []).map((c) => `${c.beat}:${c.symbol}`).join(' '))

describe('music ops stretchRhythm', () => {
  it('music ops stretchRhythm doubles every note value and re-bars the song', () => {
    const doc = undoable(score('C4/4 D4/4 E4/2 | F4/2. G4/4'), [{ op: 'stretchRhythm', factor: 2 }])
    expect(doc.global.timeSig).toEqual([4, 4])
    expect(doc.global.bpm).toBe(100)
    expect(lines(doc)).toEqual(['C4/2 D4/2', 'E4/1', 'F4/1~', 'F4/2 G4/2', ...Array(4).fill('')])
    expect(chords(doc)).toEqual(['1:C', '', '1:Am', '', '1:F', '', '1:G', ''])
  })

  it('music ops stretchRhythm halves note values, merging bars in pairs', () => {
    const doc = undoable(
      score('C4/4 D4/4 E4/2 | F4/2. G4/4 | A4/1', [
        { op: 'setBar', section: 'a', bar: 2, tempo: 80 },
        { op: 'addBar', section: 'a' },
        { op: 'setBar', section: 'a', bar: 5, key: 'G major' },
        { op: 'setBarNotes', section: 'a', bar: 5, notes: 'B4/1' },
      ]),
      [{ op: 'stretchRhythm', factor: 0.5 }],
    )
    const bars = doc.sections[0]!.bars
    expect(bars).toHaveLength(3)
    expect(lines(doc)).toEqual(['C4/8 D4/8 E4/4 F4/4. G4/8', 'A4/2 r/2', 'B4/2 r/2'])
    expect(chords(doc)).toEqual(['1:C 3:Am', '1:F 3:G', ''])
    // a tempo at the second bar of a pair is now in the middle of the bar
    expect(bars[0]!.tempo).toBeUndefined()
    expect(bars[0]!.tempoAt).toEqual([{ at: 96, bpm: 80 }])
    // the key change keeps bar 5 out of a pair: it starts the last bar
    expect(bars[2]!.key).toBe('G major')
  })

  it('music ops stretchRhythm keeps ties, lyrics, chords and tuplets consistent', () => {
    const doc = undoable(
      score('E4/8;3:2/8 D4/8 C4/8 B3/4 A3/2~ | A3/4 G3/2.', [
        { op: 'setLyric', section: 'a', bar: 2, note: 2, lang: 'en', text: 'la' },
        { op: 'setChord', section: 'a', bar: 1, beat: 2, symbol: 'E' },
      ]),
      [{ op: 'stretchRhythm', factor: 2 }],
    )
    const bars = doc.sections[0]!.bars
    expect(line(doc, 1)).toBe('E4/4;3:2/4 D4/4 C4/4 B3/2')
    // the tie into bar 2 is kept; the doubled dotted half is tied across the new bar line
    expect(line(doc, 2)).toBe('A3/1~')
    expect(bars[2]!.notes.melody!.map((e) => [e.pitch, e.dur.base, e.tie])).toEqual([
      [57, 2, undefined],
      [55, 2, true],
    ])
    expect(line(doc, 4)).toBe('G3/1')
    // the syllable stays on the note's first piece only
    const sung = bars.flatMap((b) => (b.notes.melody ?? []).filter((e) => e.lyric))
    expect(sung).toHaveLength(1)
    expect(sung[0]!.lyric![0]!.text).toBe('la')
    expect(bars[2]!.notes.melody![1]!.lyric).toBeDefined()
    // the chord at beat 2 moves to beat 3 of the first new bar
    expect(chords(doc).slice(0, 3)).toEqual(['1:C 3:E', '', '1:Am'])
  })

  it('music ops stretchRhythm on a bar range moves the bars after it', () => {
    const doc = undoable(score('C4/1 | D4/2 E4/2 | F4/1 | G4/1'), [
      { op: 'stretchRhythm', factor: 2, section: 'a', bar: 2, toBar: 3 },
    ])
    expect(lines(doc)).toEqual(['C4/1', 'D4/1', 'E4/1', 'F4/1~', 'F4/1', 'G4/1'])
    expect(chords(doc)).toEqual(['1:C', '1:Am', '', '1:F', '', '1:G'])
    // halving the doubled range gives the bars back
    const back = undoable(doc, [
      { op: 'stretchRhythm', factor: 0.5, section: 'a', bar: 2, toBar: 3 },
    ])
    expect(lines(back)).toEqual(['C4/1', 'D4/2 E4/2', 'F4/1~', 'F4/1', 'G4/1'])
  })

  it('music ops stretchRhythm refuses to halve values shorter than a 64th', () => {
    const doc = score('C4/64 D4/64 E4/32 r/16 r/8 r/4 r/2')
    const failure = rejected(doc, [{ op: 'stretchRhythm', factor: 0.5 }])
    expect(failure.op).toBe('stretchRhythm')
    expect(failure.error).toMatch(/cannot be halved: the shortest value is a 64th/)
    // the selection can still be doubled
    expect(line(undoable(doc, [{ op: 'stretchRhythm', factor: 2 }]), 1)).toMatch(/^C4\/32 D4\/32/)
  })

  it('music ops stretchRhythm refuses a tuplet that would cross a bar line', () => {
    const doc = score('C4/4 E4/4;3:2/4 D4/4 C4/4 B3/4')
    expect(rejected(doc, [{ op: 'stretchRhythm', factor: 2 }]).error).toMatch(
      /tuplet would cross a bar line/,
    )
  })

  it('music ops stretchRhythm halving after doubling gives the song back', () => {
    // (a whole note doubled becomes two tied wholes, which halving keeps as two tied halves)
    const doc = score('C4/4 D4/4 E4/2 | G4/2 G4/4 A4/4 | B4/2 C5/2 | D5/2 E5/2', [
      { op: 'setBar', section: 'a', bar: 2, key: 'D major', tempo: 90 },
      { op: 'setBar', section: 'a', bar: 3, repeatStart: true },
      { op: 'setBar', section: 'a', bar: 4, repeatEnd: 2, tempoAt: [{ at: 96, bpm: 70 }] },
      { op: 'setChord', section: 'a', bar: 4, beat: 3, symbol: 'D' },
    ])
    const doubled = undoable(doc, [{ op: 'stretchRhythm', factor: 2 }])
    expect(doubled.sections[0]!.bars).toHaveLength(8)
    expect(doubled.sections[0]!.bars[7]!.repeatEnd).toBe(2)
    // the mid-bar tempo of bar 4 now starts bar 8
    expect(doubled.sections[0]!.bars[7]!.tempoAt).toBeUndefined()
    expect(doubled.sections[0]!.bars[7]!.tempo).toBe(70)
    const back = undoable(doubled, [{ op: 'stretchRhythm', factor: 0.5 }])
    expect(serializeText(back)).toBe(serializeText(doc))
  })
})
