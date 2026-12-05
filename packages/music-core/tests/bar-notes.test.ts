// SPDX-License-Identifier: Apache-2.0
// setBarNotes and music_read's bars in the file's event grammar (docs/spec/music/format-ops.md,
// Op catalog: one notation), and note names in a pasted clip (Clipboard).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  importMusicXml,
  newScore,
  parseMusicFile,
  scoreText,
  sectionContexts,
  type MusicDoc,
} from '../src'
import { writeBar, writeEvents } from '../src/file-text'
import { rejected, sample, undoable } from './helpers'

const line = (doc: MusicDoc, bar: number, track = 'melody', section?: string) => {
  const text = scoreText(doc, section)
  const lines = text.split('\n')
  const at = lines.findIndex((l) => new RegExp(`^ {2}bar ${bar}( \\||$)`).test(l))
  return lines
    .slice(at + 1)
    .find((l) => l.startsWith(`    ${track}: `))
    ?.slice(`    ${track}: `.length)
}

/**
 * One setBarNotes op per printed track line of the score: what an agent pasting the
 * read output back would send.
 */
function rewriteOps(doc: MusicDoc): unknown[] {
  const ops: unknown[] = []
  for (const section of doc.sections) {
    let bar = 0
    for (const l of scoreText(doc, section.id).split('\n')) {
      const head = /^ {2}bar (\d+)(?: \||$)/.exec(l)
      if (head) bar = Number(head[1])
      const notes = /^ {4}([\w-]+): (.*)$/.exec(l)
      if (notes && !notes[2]!.includes(' in this bar'))
        ops.push({
          op: 'setBarNotes',
          section: section.id,
          bar,
          track: notes[1],
          notes: notes[2],
        })
    }
  }
  return ops
}

/** The text is unchanged after the round trip, and so is every bar's events. */
function roundTrips(doc: MusicDoc) {
  const ops = rewriteOps(doc)
  expect(ops.length).toBeGreaterThan(0)
  const after = undoable(doc, ops)
  expect(scoreText(after)).toBe(scoreText(doc))
  after.sections.forEach((s, i) =>
    s.bars.forEach((bar, b) =>
      expect(bar.notes, `${s.id} bar ${b + 1}`).toEqual(doc.sections[i]!.bars[b]!.notes),
    ),
  )
}

const write = (notes: string, bar = 1) =>
  undoable(newScore(), [
    { op: 'addLyricVersion', lang: 'en' },
    { op: 'setBarNotes', section: 'a', bar, notes },
  ])

describe('music ops setBarNotes', () => {
  it("music_read prints each bar's events as the file writes them", () => {
    const doc = sample()
    const text = scoreText(doc)
    for (const section of doc.sections) {
      const contexts = sectionContexts(doc, section)
      section.bars.forEach((bar, b) => {
        const marks = writeBar(bar)
        expect(text).toContain(`  bar ${b + 1}${marks ? ` | ${marks}` : ''}\n`)
        for (const [track, events] of Object.entries(bar.notes))
          expect(line(doc, b + 1, track, section.id)).toBe(writeEvents(events, contexts[b]!.key))
      })
    }
    // the old notation is gone
    for (const old of [' dyn=', ' art=', ' unit=', 'lyric="', ' chords '])
      expect(text).not.toContain(old)
  })

  it('music ops setBarNotes writes a melody across bars from compact text', () => {
    const doc = write(
      'G4/4 B4/4 D5/4 B4/4 | C5/2. r/4 | E5/8 D5/8 C5+E5/4~ C5+E5/2 | A4/8;acciaccatura G4/1',
    )
    expect(line(doc, 1)).toBe('G4/4 B4/4 D5/4 B4/4')
    expect(line(doc, 2)).toBe('C5/2. r/4')
    expect(line(doc, 3)).toBe('E5/8 D5/8 C5+E5/4~ C5+E5/2')
    expect(line(doc, 4)).toBe('A4/8;acciaccatura G4/1')
    const bar3 = doc.sections[0]!.bars[2]!.notes.melody!
    expect(bar3[2]).toEqual({ pitch: 72, chord: [76], dur: { base: 4 }, tie: true })
  })

  it("setBarNotes reads the file grammar's examples, velocities and partial ties", () => {
    for (const notes of [
      'C5/4;mf;(1 D5/8 E5/8 F5/4. G5/8;1)',
      'D5/16;acciaccatura C5/4 r/2.',
      'C4+E4+G4/2;arp=up r/4 G3/4~',
      'C4+E4/2~E4@0.8;chordVel=0.5 E4/2@0.55;pedalAt=48:up',
      'A4/2;lyric[en]=Hal-;lyric[en]2=Glo- A4/2;lyric[en]=-le-;lyric[en]2=-ry',
      'r/1;words={Allegro, ma non troppo}',
      'C5/4;staccato;accent;p;hairpin=cresc D5/4;orn=trill,upper=E5,line r/2;rehearsal=A',
    ])
      expect(line(write(notes), 1)).toBe(notes)
    // the spec's triplet example fills a 4/4 bar in both voices; a short voice ends in rests
    expect(line(write('E5/8;3:2/8 D5/8 C5/8 B4/4 A4/4 r/4 v2: G4/2. r/4'), 1)).toBe(
      'E5/8;3:2/8 D5/8 C5/8 B4/4 A4/4 r/4 v2: G4/2. r/4',
    )
    expect(line(write('E5/8;3:2/8 D5/8 C5/8 B4/4 r/4 v2: G4/2. r/4'), 1)).toBe(
      'E5/8;3:2/8 D5/8 C5/8 B4/4 r/4 r/4 v2: G4/2. r/4',
    )
    expect(write('E5/8;3:2/8 D5/8 C5/8 B4/4 r/2').sections[0]!.bars[0]!.notes.melody![0]).toEqual({
      pitch: 76,
      dur: { base: 8 },
      tuplet: { n: 3, m: 2, unit: 8 },
    })
    const [first, second] = write('C4+E4/2~E4@0.8;chordVel=0.5 E4/2@0.55;pedalAt=48:up')
      .sections[0]!.bars[0]!.notes.melody!
    expect(first).toEqual({
      pitch: 60,
      chord: [64],
      dur: { base: 2 },
      tie: [64],
      vel: 0.8,
      chordVel: [0.5],
    })
    expect(second).toMatchObject({ pitch: 64, vel: 0.55, pedalAt: [{ at: 48, pedal: 'up' }] })
    // a | inside braced text is not a bar line; repeated spaces read as one
    const doc = write('r/1;words={a | b}  |  C5/1')
    expect(line(doc, 1)).toBe('r/1;words={a | b}')
    expect(line(doc, 2)).toBe('C5/1')
  })

  it('music ops setBarNotes writes one voice and keeps the others', () => {
    const doc = write('C5/2 E5/2 v2: G4/1')
    expect(line(doc, 1)).toBe('C5/2 E5/2 v2: G4/1')
    const after = undoable(doc, [
      { op: 'setBarNotes', section: 'a', bar: 1, voice: 2, notes: 'E4/2 F4/2' },
    ])
    expect(line(after, 1)).toBe('C5/2 E5/2 v2: E4/2 F4/2')
    const voice1 = undoable(doc, [
      { op: 'setBarNotes', section: 'a', bar: 1, voice: 1, notes: 'D5/1' },
    ])
    expect(line(voice1, 1)).toBe('D5/1 v2: G4/1')
  })

  it('setBarNotes refuses a voice segment with the voice option', () => {
    const failure = rejected(newScore(), [
      { op: 'setBarNotes', section: 'a', bar: 2, voice: 2, notes: 'C4/1 | E4/2 v3: G4/2' },
    ])
    expect(failure.error).toContain('notes, bar 3')
    expect(failure.error).toContain('v3:')
    expect(failure.error).toContain('voice 2')
  })

  it('music ops setBarNotes pads a short bar with rests', () => {
    expect(line(write('C5/4 D5/8'), 1)).toBe('C5/4 D5/8 r/2 r/8')
  })

  it('music ops setBarNotes refuses an overfull bar and says how many beats are free', () => {
    const failure = rejected(newScore(), [
      { op: 'setBarNotes', section: 'a', bar: 1, notes: 'C5/4 | G4/4 B4/4 D5/4;mf C5/2;p' },
    ])
    expect(failure.reason).toBe('op_rejected')
    expect(failure.error).toContain('notes')
    expect(failure.error).toContain('bar 2')
    expect(failure.error).toContain('C5/2 needs 2 beats, 1 beat is free')
  })

  it('music ops setBarNotes refuses a bad pitch, duration or mark with field, expected and got', () => {
    const doc = newScore()
    const bad = (notes: string, bar = 1) =>
      rejected(doc, [{ op: 'setBarNotes', section: 'a', bar, notes }]).error
    expect(bad('C5/4 H4/4')).toMatch(/^notes, bar 1: "H4" is not a pitch such as C4/)
    expect(bad('C5/3', 2)).toMatch(/^notes, bar 2: "3" is not a duration/)
    expect(bad('C5/4;loud')).toMatch(/^notes, bar 1: "loud" is not a mark/)
    expect(bad('C5/4 | | D5/4')).toMatch(/^notes, bar 2: an empty bar/)
    expect(bad('C5/4 | 60/4')).toMatch(/^notes, bar 2: "60" is not a pitch/)
    expect(bad('C5/8;3:2/8 D5/8')).toMatch(/tuplet/)
  })

  it("music ops setBarNotes refuses text past the section's end", () => {
    const doc = newScore()
    const bars = doc.sections[0]!.bars.length
    const failure = rejected(doc, [
      { op: 'setBarNotes', section: 'a', bar: bars, notes: 'C5/1 | D5/1' },
    ])
    expect(failure.error).toContain(`section a has ${bars} bars`)
  })

  it('music score text round-trips through setBarNotes over the test fixtures', async () => {
    roundTrips(sample())
    for (const name of ['events.musicxml', 'directions.musicxml', 'openscore/lc6486443.mxl']) {
      const bytes = readFileSync(new URL(`./fixtures/musicxml/${name}`, import.meta.url))
      roundTrips((await importMusicXml(new Uint8Array(bytes))).doc)
    }
  })

  it('music score text round-trips through setBarNotes over library pieces', () => {
    // lyrics (Brahms), voices (Bach), the pedal and ornaments (Chopin), orchestral marks
    // (Mozart, Offenbach), a band (afrobeat)
    for (const id of [
      'classical-brahms-lullaby',
      'classical-bach-invention-13',
      'classical-chopin-nocturne-posth-csharp',
      'classical-mozart-clarinet-concerto-2',
      'classical-offenbach-can-can',
      'afrobeat-01',
    ])
      roundTrips(
        parseMusicFile(
          readFileSync(
            new URL(`../../music-library/library/pieces/${id}.gladmusic`, import.meta.url),
          ),
        ),
      )
  })
})

describe('music ops paste with note names', () => {
  const clip = (events: unknown[]) => ({
    format: 'gladmusic-clip',
    version: 1,
    kind: 'notes',
    events,
  })

  it('music ops paste takes note names and duration strings in a clip', () => {
    const doc = undoable(newScore(), [
      {
        op: 'paste',
        section: 'a',
        bar: 1,
        clip: clip([
          { pitch: 'D5', dur: '4.' },
          { pitch: 'E5', chord: ['G5'], dur: '8' },
          { pitch: null, dur: '2' },
        ]),
      },
    ])
    expect(line(doc, 1)).toBe('D5/4. E5+G5/8 r/2')
  })

  it('music ops paste refuses a bad note name in a clip with field, expected and got', () => {
    const failure = rejected(newScore(), [
      { op: 'paste', section: 'a', bar: 1, clip: clip([{ pitch: 'H4', dur: '4' }]) },
    ])
    expect(failure.error).toBe(
      'clip.events.0.pitch: expected a MIDI number 0-127 or a note name such as "F#5", got "H4"',
    )
  })
})
