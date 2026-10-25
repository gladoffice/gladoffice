// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  arrange,
  chordNote,
  exportMusicXml,
  importMusicXml,
  newScore,
  nudgePitch,
  parseKey,
  parseMusicFile,
  serializeText,
  splitLyrics,
  type MusicDoc,
  type NoteEvent,
} from '../src'
import { rejected, undoable } from './helpers'

const bar = (doc: MusicDoc, n: number, track = 'melody') =>
  doc.sections[0]!.bars[n - 1]!.notes[track]!
/** A melody of four quarters per bar: C4 D4 E4 F4 | G4~ G4 r A4 | B4 C5 D5 E5 */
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
    ...['G4', 'G4', null, 'A4'].map((pitch, i) => ({
      op: 'set_note',
      section: 'a',
      bar: 2,
      note: i + 1,
      pitch,
      dur: '4',
    })),
    { op: 'set_note', section: 'a', bar: 2, note: 1, tie: true },
    ...['B4', 'C5', 'D5', 'E5'].map((pitch, i) => ({
      op: 'set_note',
      section: 'a',
      bar: 3,
      note: i + 1,
      pitch,
      dur: '4',
    })),
  ])
}

describe('music lyrics', () => {
  it('music lyrics split a phrase on spaces, hyphens and melismas', () => {
    expect(splitLyrics('Twin-kle twin-kle lit-tle star')).toEqual([
      { text: 'Twin', syllabic: 'begin' },
      { text: 'kle', syllabic: 'end' },
      { text: 'twin', syllabic: 'begin' },
      { text: 'kle', syllabic: 'end' },
      { text: 'lit', syllabic: 'begin' },
      { text: 'tle', syllabic: 'end' },
      { text: 'star' },
    ])
    expect(splitLyrics('  A-ve Ma-ri-a_ _ ')).toEqual([
      { text: 'A', syllabic: 'begin' },
      { text: 've', syllabic: 'end' },
      { text: 'Ma', syllabic: 'begin' },
      { text: 'ri', syllabic: 'middle' },
      { text: 'a', syllabic: 'end', extend: true },
      { hold: true },
      { hold: true },
    ])
  })

  it('music ops set_lyric and set_lyrics write verses and skip rests and tied notes', () => {
    let doc = undoable(tune(), [
      { op: 'set_lyrics', section: 'a', bar: 1, text: 'Hap-py birth-day to you_ dear' },
      { op: 'set_lyric', section: 'a', bar: 1, note: 1, verse: 2, text: 'Oh', syllabic: 'single' },
    ])
    const lyric = (b: number, n: number) => bar(doc, b)[n - 1]!.lyric
    expect(lyric(1, 1)).toEqual([
      { text: 'Hap', syllabic: 'begin' },
      { text: 'Oh', verse: 2 },
    ])
    expect(lyric(1, 2)).toEqual([{ text: 'py', syllabic: 'end' }])
    expect(lyric(1, 4)).toEqual([{ text: 'day', syllabic: 'end' }])
    // G4 tied to G4: the continuation and the rest get no syllable
    expect(lyric(2, 1)).toEqual([{ text: 'to' }])
    expect(lyric(2, 2)).toBeUndefined()
    expect(lyric(2, 3)).toBeUndefined()
    expect(lyric(2, 4)).toEqual([{ text: 'you', extend: true }])
    expect(lyric(3, 1)).toBeUndefined()
    expect(lyric(3, 2)).toEqual([{ text: 'dear' }])
    expect(serializeText(doc)).toContain('"schema": 4')
    doc = undoable(doc, [
      { op: 'set_lyric', section: 'a', bar: 1, note: 1, text: null },
      { op: 'set_lyric', section: 'a', bar: 1, note: 1, verse: 2, text: null },
    ])
    expect(lyric(1, 1)).toBeUndefined()
    expect(
      rejected(tune(), [{ op: 'set_lyric', section: 'a', bar: 2, note: 3, text: 'la' }]).error,
    ).toMatch(/rest/)
    expect(
      rejected(tune(), [
        { op: 'set_lyrics', section: 'a', bar: 3, text: 'one two three four five' },
      ]).error,
    ).toMatch(/1 syllable/)
  })

  it('music file writes schema 4 for lyrics and blended chords and refuses them in schema 3', () => {
    const doc = undoable(tune(), [
      { op: 'set_lyric', section: 'a', bar: 1, note: 1, text: 'la' },
      { op: 'set_note', section: 'a', bar: 3, note: 1, chord: ['D5', 'F#5'], blend: true },
    ])
    const text = serializeText(doc)
    expect(text).toContain('"schema": 4')
    expect(text).toContain('"lyric": [{"text": "la"}]')
    expect(text).toContain('"blend": true')
    expect(serializeText(parseMusicFile(text))).toBe(text)
    expect(() => parseMusicFile(text.replace('"schema": 4', '"schema": 3'))).toThrow(/lyric/)
    const blendOnly = serializeText(
      undoable(tune(), [
        { op: 'set_note', section: 'a', bar: 3, note: 1, chord: ['D5'], blend: true },
      ]),
    )
    expect(() => parseMusicFile(blendOnly.replace('"schema": 4', '"schema": 3'))).toThrow(/blend/)
  })

  it('music parse refuses a lyric on a rest, a repeated verse and a blend without a chord', () => {
    const text = serializeText(
      undoable(tune(), [{ op: 'set_lyric', section: 'a', bar: 1, note: 1, text: 'la' }]),
    )
    const edit = (from: string, to: string) => () => parseMusicFile(text.replace(from, to))
    expect(
      edit(
        '{"pitch": 60, "dur": {"base": 4}, "lyric"',
        '{"pitch": null, "dur": {"base": 4}, "lyric"',
      ),
    ).toThrow(/rest/)
    expect(edit('"lyric": [{"text": "la"}]', '"lyric": [{"text": "la"}, {"text": "lo"}]')).toThrow(
      /verse/,
    )
    expect(edit('"lyric": [{"text": "la"}]', '"blend": true')).toThrow(/blend/)
    expect(
      rejected(tune(), [{ op: 'set_note', section: 'a', bar: 1, note: 1, blend: true }]).error,
    ).toMatch(/chord/)
  })

  it('music arrange plays a blended chord as one event', () => {
    const doc = undoable(tune(), [
      {
        op: 'set_note',
        section: 'a',
        bar: 3,
        note: 1,
        chord: ['D5', 'F#5'],
        blend: true,
        vel: 0.5,
        tie: true,
      },
      {
        op: 'set_note',
        section: 'a',
        bar: 3,
        note: 2,
        pitch: 'B4',
        chord: ['D5', 'F#5'],
        blend: true,
      },
    ])
    const events = arrange(doc).tracks[0]!.events.filter((e) => e.start >= 8)
    // tied: one event of all three pitches over both quarters, at the first's velocity
    expect(events[0]).toMatchObject({ start: 8, dur: 2, pitches: [71, 74, 78], vel: 0.5 })
    expect(events[1]).toMatchObject({ start: 10, pitches: [74] })
    // without blend each pitch is its own event
    const plain = undoable(doc, [{ op: 'set_note', section: 'a', bar: 3, note: 1, blend: false }])
    expect(arrange(plain).tracks[0]!.events.filter((e) => e.start === 8)).toHaveLength(3)
  })

  it('musicxml imports and exports lyrics with verses, syllabic and extend', async () => {
    const doc = undoable(tune(), [
      { op: 'set_lyrics', section: 'a', bar: 1, text: 'Hap-py birth-day to you_ dear' },
      { op: 'set_lyric', section: 'a', bar: 1, note: 2, verse: 2, text: 'oh & ah' },
    ])
    const { text, report } = exportMusicXml(doc)
    expect(text).toContain('<lyric number="1"><syllabic>begin</syllabic><text>Hap</text></lyric>')
    expect(text).toContain(
      '<lyric number="2"><syllabic>single</syllabic><text>oh &amp; ah</text></lyric>',
    )
    expect(text).toContain('<text>you</text><extend/></lyric>')
    expect(report.some((r) => /lyric/.test(r.what))).toBe(false)
    const back = (await importMusicXml(text, { defaultMix: false })).doc
    const lyrics = (d: MusicDoc, id: string) =>
      d.sections[0]!.bars.flatMap((b) => (b.notes[id] ?? []).map((e: NoteEvent) => e.lyric ?? null))
    expect(lyrics(back, back.tracks[0]!.id).slice(0, 12)).toEqual(lyrics(doc, 'melody'))
    const imported = await importMusicXml(
      text.replace('<text>Hap</text>', '<text>Hap</text><elision>‿</elision><text>py</text>'),
      { defaultMix: false },
    )
    expect(
      imported.doc.sections[0]!.bars[0]!.notes[imported.doc.tracks[0]!.id]![0]!.lyric![0]!.text,
    ).toBe('Hap‿py')
    expect(imported.report.some((r) => r.what === 'lyrics')).toBe(false)
  })
})

describe('music note moves', () => {
  const c = parseKey('C major')!
  it('music ops move_notes moves pitches diatonically and chromatically, spelled in the key', () => {
    expect(nudgePitch(64, { semitones: 1 }, c)).toBe(65)
    expect(nudgePitch(64, { steps: 1 }, c)).toBe(65)
    expect(nudgePitch(65, { steps: 1 }, c)).toBe(67)
    expect(nudgePitch(66, { steps: 1 }, parseKey('G major')!)).toBe(67)
    // a chromatic note keeps its offset from the key, as transpose does: B natural in F major
    expect(nudgePitch(71, { steps: 1 }, parseKey('F major')!)).toBe(73)
    const doc = undoable(tune(), [
      {
        op: 'move_notes',
        section: 'a',
        notes: [
          { bar: 1, note: 3 },
          { bar: 2, note: 3 },
          { bar: 3, note: 1 },
        ],
        steps: 1,
      },
      { op: 'move_notes', section: 'a', notes: [{ bar: 1, note: 1 }], semitones: -1 },
    ])
    expect(bar(doc, 1).map((e) => e.pitch)).toEqual([59, 62, 65, 65])
    expect(bar(doc, 2)[2]!.pitch).toBeNull()
    expect(bar(doc, 3)[0]!.pitch).toBe(72)
    expect(
      rejected(tune(), [{ op: 'move_notes', section: 'a', notes: [{ bar: 1, note: 1 }] }]).error,
    ).toMatch(/steps|semitones|ticks/)
  })

  it('music ops move_notes moves an onset within the bar', () => {
    // E4 (note 3) an eighth later: D4 before it keeps its place, F4 loses its first half
    const later = undoable(tune(), [
      { op: 'move_notes', section: 'a', notes: [{ bar: 1, note: 3 }], ticks: 24 },
    ])
    expect(bar(later, 1).map((e) => [e.pitch, e.dur.base, e.dur.dots ?? 0])).toEqual([
      [60, 4, 0],
      [62, 4, 0],
      [null, 8, 0],
      [64, 4, 0],
      [null, 8, 0],
    ])
    // D4 a quarter earlier: it covers C4, its old place is a rest
    const earlier = undoable(tune(), [
      { op: 'move_notes', section: 'a', notes: [{ bar: 1, note: 2 }], ticks: -48, semitones: 2 },
    ])
    expect(bar(earlier, 1).map((e) => e.pitch)).toEqual([64, null, 64, 65])
    expect(
      rejected(tune(), [
        { op: 'move_notes', section: 'a', notes: [{ bar: 1, note: 4 }], ticks: 48 },
      ]).error,
    ).toMatch(/bar/)
    expect(
      rejected(tune(), [
        {
          op: 'move_notes',
          section: 'a',
          notes: [
            { bar: 1, note: 1 },
            { bar: 1, note: 2 },
          ],
          ticks: 48,
        },
      ]).error,
    ).toMatch(/one note/)
  })
})

describe('music single chord notes', () => {
  /** bar 1 note 1: C4 E4 G4 (velocities .8 .6 .4), tied by its E4 and G4 */
  const triad = () =>
    undoable(tune(), [
      { op: 'set_note', section: 'a', bar: 1, note: 1, pitch: 'C4', chord: ['E4', 'G4'], vel: 0.8 },
    ])
  const withMarks = (doc: MusicDoc) => {
    const event = bar(doc, 1)[0]!
    event.chordVel = [0.6, 0.4]
    event.tie = [64, 67]
    return doc
  }

  it('music ops delete_note with a pitch removes one pitch of a chord', () => {
    const doc = withMarks(triad())
    const noE = undoable(doc, [{ op: 'delete_note', section: 'a', bar: 1, note: 1, pitch: 'E4' }])
    expect(bar(noE, 1)[0]).toMatchObject({ pitch: 60, chord: [67], chordVel: [0.4], tie: [67] })
    // the main pitch: the lowest left takes its place, with its velocity
    const noC = undoable(doc, [{ op: 'delete_note', section: 'a', bar: 1, note: 1, pitch: 60 }])
    expect(bar(noC, 1)[0]).toMatchObject({ pitch: 64, chord: [67], chordVel: [0.4], vel: 0.6 })
    // the last pitch left: a rest, as without pitch
    const one = undoable(noE, [
      { op: 'delete_note', section: 'a', bar: 1, note: 1, pitch: 67 },
      { op: 'delete_note', section: 'a', bar: 1, note: 1, pitch: 60 },
    ])
    expect(bar(one, 1)[0]!.pitch).toBeNull()
    expect(bar(one, 1)[0]!.chord).toBeUndefined()
    expect(
      rejected(doc, [{ op: 'delete_note', section: 'a', bar: 1, note: 1, pitch: 62 }]).error,
    ).toMatch(/pitch/)
  })

  it('music ops move_notes with a pitch moves one pitch of a chord', () => {
    const doc = withMarks(triad())
    const up = undoable(doc, [
      { op: 'move_notes', section: 'a', notes: [{ bar: 1, note: 1, pitch: 'E4' }], steps: 1 },
    ])
    expect(bar(up, 1)[0]).toMatchObject({ pitch: 60, chord: [65, 67], chordVel: [0.6, 0.4] })
    expect(bar(up, 1)[0]!.tie).toEqual([65, 67])
    // the main pitch moves above the others: the chord stays sorted, velocities follow
    const high = undoable(doc, [
      { op: 'move_notes', section: 'a', notes: [{ bar: 1, note: 1, pitch: 60 }], semitones: 12 },
    ])
    expect(bar(high, 1)[0]).toMatchObject({ pitch: 72, chord: [64, 67], chordVel: [0.6, 0.4] })
    expect(
      rejected(doc, [
        { op: 'move_notes', section: 'a', notes: [{ bar: 1, note: 1, pitch: 64 }], steps: 2 },
      ]).error,
    ).toMatch(/already/)
    expect(
      rejected(doc, [
        { op: 'move_notes', section: 'a', notes: [{ bar: 1, note: 1, pitch: 61 }], steps: 1 },
      ]).error,
    ).toMatch(/pitch/)
    // one pitch alone, for a one-note clip
    expect(chordNote(bar(doc, 1)[0]!, 64)).toEqual({
      pitch: 64,
      dur: { base: 4 },
      vel: 0.6,
      tie: true,
    })
    expect(chordNote(bar(doc, 1)[0]!, 60)).toEqual({ pitch: 60, dur: { base: 4 }, vel: 0.8 })
  })
})
