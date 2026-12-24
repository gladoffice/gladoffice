// SPDX-License-Identifier: Apache-2.0
// The spelling a note was written with (docs/spec/music/format-ops.md, Event strings): kept
// where it is not the key's, and given up by what moves the note or changes its key.
import { describe, expect, it } from 'vitest'
import { newScore, parseMusicFile, writeMusicText, type MusicDoc } from '../src'
import { copySelection } from '../src/clipboard'
import { undoable } from './helpers'

/** Purcell's way: G minor written as two flats that call themselves major. */
const LINE = 'G4/4 F#4/4 Gb4/4 D4+F#4/4~F#4;(1'
function song(line = LINE): { text: string; doc: MusicDoc; melody: string } {
  const doc = newScore('Spelled')
  doc.global.key = 'Bb major'
  const melody = doc.tracks.find((t) => t.kind === 'notes')!.id
  doc.sections[0]!.bars[0]!.notes[melody] = [{ pitch: 60, dur: { base: 1 } }]
  const text = writeMusicText(doc).replace(
    new RegExp(`"${melody}": "[^"]*"`),
    `"${melody}": "${line}"`,
  )
  return { text, doc: parseMusicFile(text), melody }
}
const lineOf = (doc: MusicDoc, melody: string) =>
  new RegExp(`"${melody}": "([^"]*)"`).exec(writeMusicText(doc))![1]
const events = (doc: MusicDoc, melody: string) => doc.sections[0]!.bars[0]!.notes[melody]!

describe('the written spelling of a note', () => {
  it('a file keeps a spelling that is not the key’s, and one without any is the same bytes', () => {
    const { text, doc, melody } = song()
    expect(events(doc, melody).map((e) => e.spelled)).toEqual([
      undefined,
      ['F#4'],
      undefined,
      ['F#4'],
    ])
    expect(events(doc, melody).map((e) => e.pitch)).toEqual([67, 66, 66, 62])
    expect(writeMusicText(doc)).toBe(text)
    // no newer version: any reader of 2.0 reads any spelling
    expect(text).not.toContain('"minor"')
    const byKey = song('G4/4 Gb4/4 A4/4 D4+Gb4/4')
    expect(JSON.stringify(byKey.doc)).not.toContain('spelled')
    expect(writeMusicText(byKey.doc)).toBe(byKey.text)
  })

  it('a moved note, a new pitch, new bars and a new key go by the key', () => {
    const { doc, melody } = song()
    const at = { section: doc.sections[0]!.id, bar: 1 }
    const line = (...ops: unknown[]) => lineOf(undoable(doc, ops), melody)
    const up = { op: 'transposePiece', semitones: 12 }
    expect(line(up)).toBe('G5/4 Gb5/4 Gb5/4 D5+Gb5/4~Gb5;(1')
    expect(line(up, { op: 'transposePiece', semitones: -12 })).toBe(
      'G4/4 Gb4/4 Gb4/4 D4+Gb4/4~Gb4;(1',
    )
    expect(line({ op: 'setNote', ...at, note: 2, pitch: 'Gb4', track: melody })).toBe(
      'G4/4 Gb4/4 Gb4/4 D4+F#4/4~F#4;(1',
    )
    expect(line({ op: 'setBarNotes', ...at, track: melody, notes: LINE })).toBe(
      'G4/4 Gb4/4 Gb4/4 D4+Gb4/4~Gb4;(1',
    )
    expect(line({ op: 'setGlobal', key: 'D major' })).toBe('G4/4 F#4/4 F#4/4 D4+F#4/4~F#4;(1')
    expect(line({ op: 'setGlobal', key: 'Eb major' })).toBe('G4/4 Gb4/4 Gb4/4 D4+Gb4/4~Gb4;(1')
    expect(line({ op: 'setBar', ...at, key: 'Ab major' })).toBe('G4/4 Gb4/4 Gb4/4 D4+Gb4/4~Gb4;(1')
    // a copied note keeps it, and so does what changes neither pitch nor key
    const clip = copySelection(doc, { kind: 'notes', ...at, track: melody, note: 2 })
    expect(line({ op: 'paste', ...at, track: melody, note: 1, clip })).toMatch(
      /^F#4\/4 Gb4\/4 D4\+F#4/,
    )
    expect(line({ op: 'setNote', ...at, note: 2, vel: 0.5, track: melody })).toContain('F#4/4@0.5')
    expect(line({ op: 'setGlobal', bpm: 90 })).toBe(LINE)
  })
})
