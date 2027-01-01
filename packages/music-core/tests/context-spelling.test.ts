// SPDX-License-Identifier: Apache-2.0
/** Respelling (docs/spec/music/format-ops.md). */
import { beforeAll, describe, expect, it } from 'vitest'
import {
  applyMusicOps,
  exportMidi,
  importMidi,
  loadLateOps,
  newScore,
  type MusicDoc,
  type NoteEvent,
} from '../src'
import { parseKey, parsePitchName, pitchName } from '../src/theory'

beforeAll(loadLateOps)

/** Quarters by name ("+" joins a chord's), four a bar, over one chord symbol. */
function song(key: string, notes: string, chord?: string): MusicDoc {
  const doc = newScore('Names')
  doc.global.key = key
  const events = notes.split(' ').map((names): NoteEvent => {
    const [first, ...chord] = names.split('+').map((name) => parsePitchName(name)!)
    return { pitch: first!, dur: { base: 4 }, ...(chord.length ? { chord } : {}) }
  })
  doc.sections[0]!.bars = Array.from({ length: Math.ceil(events.length / 4) }, (_, i) => ({
    ...(chord && !i ? { chords: [{ beat: 1, symbol: chord }] } : {}),
    notes: { melody: events.slice(i * 4, i * 4 + 4) },
  }))
  return doc
}
const events = (doc: MusicDoc) => doc.sections[0]!.bars.flatMap((bar) => bar.notes.melody ?? [])
const names = (doc: MusicDoc) => {
  const key = parseKey(doc.global.key)!
  return events(doc)
    .map((e) => [e.pitch!, ...(e.chord ?? [])].map((p) => pitchName(p, key, e.spelled)).join('+'))
    .join(' ')
}
function apply(doc: MusicDoc, op: object = {}) {
  const result = applyMusicOps(doc, [{ op: 'respellNotes', ...op }])
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result
}
const respelled = (...args: Parameters<typeof song>) => names(apply(song(...args)).doc)

it('a key is made once, however often a long score asks for it', () => {
  expect(parseKey('D minor')).toBe(parseKey('D minor'))
  expect(parseKey('H major')).toBeUndefined()
})

describe('respellNotes', () => {
  it('names a chromatic note as the notes around it would, each as a keynote', () => {
    // the keys the song passes through: A minor, F minor, D minor, E♭
    expect(respelled('C major', 'E4 G#4 B4 E5 A4 C5 G#4 A4')).toBe('E4 G#4 B4 E5 A4 C5 G#4 A4')
    expect(respelled('C major', 'C4 F4 Ab4 C5 F5 C5 Ab4 F4')).toBe('C4 F4 Ab4 C5 F5 C5 Ab4 F4')
    expect(respelled('C major', 'A4 C#5 E5 G5 F5 D5 A4 D5')).toBe('A4 C#5 E5 G5 F5 D5 A4 D5')
    // flats in a key of sharps, where the key's own side is sharp
    expect(respelled('D major', 'D4 F4 A4 D5 Bb4 G4 D4 F4')).toBe('D4 F4 A4 D5 Bb4 G4 D4 F4')
  })
  it('weighs in the semitone steps of the voice', () => {
    expect(respelled('D major', 'D4 D#4 E4 F#4 G4 G#4 A4 A4')).toBe('D4 D#4 E4 F#4 G4 G#4 A4 A4')
    expect(respelled('C major', 'G4 B4 Bb4 A4 G4 F4 E4 C4')).toBe('G4 B4 Bb4 A4 G4 F4 E4 C4')
  })
  it('takes the name of the chord symbol first', () => {
    // up to B, but the seventh of B♭7
    expect(respelled('D major', 'Ab4 A4 A#4 B4', 'Bb7')).toBe('Ab4 A4 Bb4 B4')
    expect(respelled('C major', 'E4 Ab4 G4 E4', 'E7')).toBe('E4 G#4 G4 E4')
  })
  it('leaves the key’s own names, a minor key’s raised sixth and seventh with them', () => {
    expect(respelled('A minor', 'E4 F#4 G#4 F4')).toBe('E4 F#4 G#4 F4')
    expect(apply(song('A minor', 'E4 F#4 G#4 F4')).summary).toEqual(['0 events respelled'])
  })
  it('names each note of a chord, and a tied note as it began', () => {
    expect(respelled('C major', 'C4+F#4 D4+G4')).toBe('C4+F#4 D4+G4')
    const doc = song('C major', 'C4 C#4 Db4 C4')
    events(doc)[1]!.tie = true
    // the second alone would be D♭, going down
    expect(names(apply(doc).doc)).toBe('C4 Db4 Db4 C4')
    const up = song('C major', 'D4 D#4 D#4 E4')
    events(up)[1]!.tie = true
    const out = names(apply(up).doc).split(' ')
    expect(out[1]).toBe(out[2])
  })
  it('carries a tie’s name over a key change and past the bars named', () => {
    const doc = song('C major', 'A4 C#5 E5 C#5 C#5 F4 A4 F4')
    doc.sections[0]!.bars[1]!.key = 'F major'
    events(doc)[3]!.tie = true
    events(doc)[3]!.spelled = ['C#5']
    const after = events(apply(doc).doc)
    expect(pitchName(73, parseKey('F major')!, after[4]!.spelled)).toBe('C#5')
    const flat = song('C major', 'C4 F4 C5 G#4 G#4 F4 G4 F4')
    events(flat)[3]!.tie = true
    expect(names(apply(flat, { section: 'a', bar: 1 }).doc)).toBe('C4 F4 C5 Ab4 Ab4 F4 G4 F4')
  })
  it('keeps a name the user gave one of the key’s own notes', () => {
    const doc = song('D major', 'Db4 F4 Ab4 F4', 'Db')
    events(doc)[0]!.spelled = ['Db4']
    expect(names(apply(doc).doc)).toBe('Db4 F4 Ab4 F4')
  })
  it('works on the bars, track and voice it names, and goes back to the key', () => {
    const doc = song('C major', 'C4 C#4 D4 D4 C4 C#4 D4 D4')
    const op = { section: 'a', bar: 2, track: 'melody' }
    const before = names(doc)
    const after = names(apply(doc, op).doc)
    expect(after.split(' ').slice(0, 4)).toEqual(before.split(' ').slice(0, 4))
    expect(after.split(' ')[5]).toBe('C#4')
    expect(names(apply(doc, { ...op, voice: 2 }).doc)).toBe(before)
    expect(names(apply(apply(doc).doc, { byKey: true }).doc)).toBe(before)
    for (const [bad, what] of [
      [{ bar: 1 }, /need a section/],
      [{ section: 'a', bar: 2, toBar: 1 }, /before bar/],
      [{ section: 'a', bar: 9 }, /bar/],
      [{ track: 'bass' }, /bass/],
    ] as const) {
      const result = applyMusicOps(doc, [{ op: 'respellNotes', ...bad }])
      expect(JSON.stringify(result)).toMatch(what)
      expect(result).toHaveProperty('failure')
    }
  })
})

it('a MIDI file’s chromatic notes are named from their context', () => {
  const { bytes } = exportMidi(song('D major', 'D4 F4 A4 D5 Bb4 G4 D4 F4'))
  const { doc } = importMidi(bytes)
  const track = doc.tracks.find((t) => t.kind === 'notes')!.id
  const read = doc.sections.flatMap((s) => s.bars.flatMap((bar) => bar.notes[track] ?? []))
  const key = parseKey(doc.global.key)!
  expect(
    read
      .filter((e) => e.pitch !== null)
      .map((e) => pitchName(e.pitch!, key, e.spelled))
      .slice(0, 8)
      .join(' '),
  ).toBe('D4 F4 A4 D5 Bb4 G4 D4 F4')
})
