// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { musicOpCatalogBody, newScore, type MusicDoc } from '../src'
import { rejected, sample, undoable } from './helpers'

/** every written pitch of the notes tracks, chord notes included */
const pitches = (doc: MusicDoc, track: string) =>
  doc.sections.flatMap((s) =>
    s.bars.flatMap((b) =>
      (b.notes[track] ?? []).flatMap((e) =>
        e.pitch === null ? [] : [e.pitch, ...(e.chord ?? [])],
      ),
    ),
  )
const chords = (doc: MusicDoc) =>
  doc.sections.flatMap((s) => s.bars.flatMap((b) => (b.chords ?? []).map((c) => c.symbol)))

describe('music ops transposePiece', () => {
  it('music ops transposePiece moves every note, chord symbol and key', () => {
    const doc = sample()
    const notes = doc.tracks.filter((t) => t.kind === 'notes').map((t) => t.id)
    const out = undoable(doc, [
      { op: 'setBar', section: doc.sections[0]!.id, bar: 2, key: 'B minor' },
      { op: 'setChord', section: doc.sections[0]!.id, bar: 2, beat: 1, symbol: 'D/F#' },
      { op: 'transposePiece', semitones: 3 },
    ])
    expect(out.global.key).toBe('F major')
    expect(out.sections[0]!.bars[1]!.key).toBe('D minor')
    for (const id of notes) expect(pitches(out, id)).toEqual(pitches(doc, id).map((p) => p + 3))
    // D major chords become F major chords, a slash bass moves with them
    expect(chords(doc).slice(0, 1)).toEqual(['D'])
    expect(chords(out)[0]).toBe('F')
    expect(chords(out)[1]).toBe('F/A')
    expect(chords(out)).not.toContain('D')
  })

  it('music ops transposePiece moves partial tie pitches and ornament auxiliaries with their notes', () => {
    const doc = undoable(newScore(), [
      { op: 'addTrack', kind: 'notes', id: 'lead' },
      { op: 'setNote', section: 'a', bar: 1, note: 1, track: 'lead', pitch: 60, dur: '2' },
      { op: 'setNote', section: 'a', bar: 1, note: 2, track: 'lead', pitch: 64, dur: '2' },
    ])
    // a chord with only its E tied on, and a mordent and a trill with their own auxiliaries
    const [first, second] = doc.sections[0]!.bars[0]!.notes.lead!
    Object.assign(first!, { chord: [64, 67], tie: [64], orn: { type: 'mordent', lower: 59 } })
    Object.assign(second!, { orn: { type: 'trill', upper: 66 } })
    const out = undoable(doc, [{ op: 'transposePiece', semitones: 2 }])
    const [a, b] = out.sections[0]!.bars[0]!.notes.lead!
    expect(a).toMatchObject({ pitch: 62, chord: [66, 69], tie: [66] })
    expect(a!.orn).toMatchObject({ type: 'mordent', lower: 61 })
    expect(b).toMatchObject({ pitch: 66 })
    expect(b!.orn).toMatchObject({ type: 'trill', upper: 68 })
  })

  it('music ops transposePiece spells the new key with the fewest accidentals', () => {
    const key = (from: string, semitones: number) =>
      undoable(newScore(), [
        { op: 'setGlobal', key: from },
        { op: 'transposePiece', semitones },
      ]).global.key
    expect(key('C major', 1)).toBe('Db major')
    expect(key('C major', -1)).toBe('B major')
    expect(key('C major', 6)).toBe('F# major')
    expect(key('A minor', 1)).toBe('Bb minor')
    expect(key('A minor', -2)).toBe('G minor')
    expect(key('A minor', 12)).toBe('A minor')
  })

  it('music ops transposePiece renames the key in a title that states it', () => {
    const title = (from: string, text: string, semitones = 2) =>
      undoable(newScore(), [
        { op: 'setGlobal', key: from },
        { op: 'setMeta', title: text },
        { op: 'transposePiece', semitones },
      ]).meta.title
    expect(title('G minor', 'Minuet in G minor, BWV 842')).toBe('Minuet in A minor, BWV 842')
    expect(title('Eb major', 'Sonata in E♭ major', 2)).toBe('Sonata in F major')
    expect(title('C major', 'Waltz in C', 1)).toBe('Waltz in Db')
    expect(title('F major', 'Sonata in F♯ minor')).toBe('Sonata in F♯ minor')
    expect(title('G minor', 'Minuet', 2)).toBe('Minuet')
    expect(title('G minor', 'Song in Gmajor time')).toBe('Song in Gmajor time')
    expect(title('A major', 'Dancing in A Dream')).toBe('Dancing in A Dream')
  })

  it('music ops transposePiece renames the key in a section name that states it', () => {
    const doc = sample()
    const [first, second] = doc.sections
    first!.name = 'Minuet in G minor, BWV 842'
    const out = undoable(doc, [
      { op: 'setGlobal', key: 'G minor' },
      { op: 'transposePiece', semitones: 2 },
    ])
    expect(out.sections[0]!.name).toBe('Minuet in A minor, BWV 842')
    if (second) expect(out.sections[1]!.name).toBe(second.name)
  })

  it('music ops transposePiece leaves drum-voice notes tracks and rejects pitches out of range', () => {
    const doc = undoable(newScore(), [
      { op: 'addTrack', kind: 'notes', preset: 'kick', id: 'kit' },
      { op: 'setNote', section: 'a', bar: 1, note: 1, track: 'kit', pitch: 36, dur: '4' },
      { op: 'addTrack', kind: 'notes', id: 'lead' },
      { op: 'setNote', section: 'a', bar: 1, note: 1, track: 'lead', pitch: 120, dur: '4' },
    ])
    const up = undoable(doc, [{ op: 'transposePiece', semitones: 2 }])
    expect(pitches(up, 'kit')).toEqual([36])
    expect(pitches(up, 'lead')).toEqual([122])
    expect(rejected(doc, [{ op: 'transposePiece', semitones: 12 }]).error).toMatch(/MIDI 0-127/)
    expect(musicOpCatalogBody().ops.find((o) => o.op === 'transposePiece')?.group).toBe('song')
  })
})
