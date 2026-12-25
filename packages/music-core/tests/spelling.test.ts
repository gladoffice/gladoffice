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

  it('an op keeps the name it is given; a number keeps the name the note has for it', () => {
    const { doc, melody } = song()
    const at = { section: doc.sections[0]!.id, bar: 1, track: melody }
    const line = (...ops: unknown[]) => lineOf(undoable(doc, ops), melody)
    const set = (note: number, more: object) => ({ op: 'setNote', ...at, note, ...more })
    expect(line({ op: 'setBarNotes', ...at, notes: LINE })).toBe(LINE)
    expect(line(set(3, { pitch: 'f#4' }))).toBe('G4/4 F#4/4 F#4/4 D4+F#4/4~F#4;(1')
    expect(line(set(2, { pitch: 66 }), set(3, { pitch: 66 }))).toBe(LINE)
    expect(line(set(2, { pitch: 67 }), set(2, { pitch: 66 }))).toMatch(/^G4\/4 Gb4\/4 /)
    expect(line(set(4, { pitch: 60 }))).toMatch(/ C4\+F#4\/4~F#4;\(1$/)
    expect(line(set(1, { chord: ['C#5', 'Gb5'] }))).toMatch(/^G4\+C#5\+Gb5\/4 /)
    const before = { ...at, note: 1, pitch: 'F#4' }
    expect(line({ op: 'insertNote', ...before, dur: '4' })).toBe('F#4/4 G4/4 F#4/4 Gb4/4')
    expect(line({ op: 'insertGrace', ...before })).toMatch(/^F#4\/8;acciaccatura G4\/4 /)
  })

  it('a step and an ornament go from the letter the note is written on', () => {
    const { doc, melody } = song()
    const at = { section: doc.sections[0]!.id, track: melody }
    const run = (...ops: unknown[]) => undoable(doc, ops)
    const line = (...ops: unknown[]) => lineOf(run(...ops), melody)
    const move = (steps: number, ref: object) => ({
      ...{ op: 'moveNotes', ...at, steps, notes: [{ bar: 1, ...ref }] },
    })
    // from F to G, not over it to A flat, and on to A
    expect(line(move(1, { note: 2 }))).toMatch(/^G4\/4 G#4\/4 /)
    expect(line(move(2, { note: 2 }))).toMatch(/^G4\/4 A#4\/4 /)
    expect(line(move(1, { note: 3 }))).toContain(' Ab4/4 ')
    expect(line(move(1, { note: 4, pitch: 66 }))).toMatch(/ D4\+G#4\/4~G#4;\(1$/)
    expect(line(move(1, { note: 4, pitch: 62 }))).toMatch(/ Eb4\+F#4\/4~F#4;\(1$/)
    expect(line({ op: 'transpose', ...at, steps: 1 })).toBe('A4/4 G#4/4 Ab4/4 Eb4+G#4/4~G#4;(1')
    expect(line({ op: 'transpose', ...at, semitones: 2 })).toBe('A4/4 Ab4/4 Ab4/4 E4+Ab4/4~Ab4;(1')
    // single steps through notes the key names itself (B natural) keep the offset, both ways
    const steps = (n: number, by: number) => Array.from({ length: n }, () => move(by, { note: 2 }))
    expect(line(...steps(4, 1))).toMatch(/^G4\/4 C#5\/4 /)
    expect(line(...steps(8, 1), ...steps(8, -1))).toBe(LINE)
    const orn = (note: number, type: string) =>
      events(run({ op: 'setExpression', ...at, bar: 1, note, orn: { type } }), melody)[note - 1]!
        .orn
    expect(orn(2, 'turn')).toEqual({ type: 'turn', upper: 67, lower: 63 })
    expect(orn(3, 'turn')).toEqual({ type: 'turn', upper: 69, lower: 65 })
  })
})
