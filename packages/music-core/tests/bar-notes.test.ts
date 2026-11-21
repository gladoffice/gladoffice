// SPDX-License-Identifier: Apache-2.0
// set_bar_notes and the score text parser (docs/spec/music/format-ops.md, Op catalog), and
// note names in a pasted clip (Clipboard).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { importMusicXml, newScore, scoreText, type MusicDoc } from '../src'
import { rejected, sample, undoable } from './helpers'

const line = (doc: MusicDoc, bar: number, track = 'melody', section?: string) => {
  const text = scoreText(doc, section)
  const lines = text.split('\n')
  const at = lines.findIndex((l) => l.startsWith(`  bar ${bar} |`))
  return lines
    .slice(at + 1)
    .find((l) => l.startsWith(`    ${track}: `))
    ?.slice(`    ${track}: `.length)
}

/**
 * One set_bar_notes op per printed track line of the score: what an agent pasting the
 * read output back would send.
 */
function rewriteOps(doc: MusicDoc): unknown[] {
  const ops: unknown[] = []
  for (const section of doc.sections) {
    let bar = 0
    for (const l of scoreText(doc, section.id).split('\n')) {
      const head = /^ {2}bar (\d+) \|/.exec(l)
      if (head) bar = Number(head[1])
      const notes = /^ {4}([\w-]+): (.*)$/.exec(l)
      if (notes && !notes[2]!.includes(' in this bar'))
        ops.push({
          op: 'set_bar_notes',
          section: section.id,
          bar,
          track: notes[1],
          notes: notes[2],
        })
    }
  }
  return ops
}

function roundTrips(doc: MusicDoc) {
  const ops = rewriteOps(doc)
  expect(ops.length).toBeGreaterThan(0)
  const after = undoable(doc, ops)
  expect(scoreText(after)).toBe(scoreText(doc))
}

describe('music ops set_bar_notes', () => {
  it('music ops set_bar_notes writes a melody across bars from compact text', () => {
    const doc = undoable(newScore(), [
      {
        op: 'set_bar_notes',
        section: 'a',
        bar: 1,
        notes:
          'G4/4 B4/4 D5/4 B4/4 | C5/2. r/4 | E5/8 D5/8 C5+E5/4~ C5+E5/2 | (A4)/8 acciaccatura G4/1',
      },
    ])
    expect(line(doc, 1)).toBe('G4/4 B4/4 D5/4 B4/4')
    expect(line(doc, 2)).toBe('C5/2. r/4')
    expect(line(doc, 3)).toBe('E5/8 D5/8 C5+E5/4~ C5+E5/2')
    expect(line(doc, 4)).toBe('(A4)/8 acciaccatura G4/1')
    const bar3 = doc.sections[0]!.bars[2]!.notes.melody!
    expect(bar3[2]).toEqual({ pitch: 72, chord: [76], dur: { base: 4 }, tie: true })
  })

  it('music ops set_bar_notes writes one voice and keeps the others', () => {
    const doc = undoable(newScore(), [
      { op: 'set_bar_notes', section: 'a', bar: 1, notes: 'C5/2 E5/2 G4/1 v2' },
    ])
    expect(line(doc, 1)).toBe('C5/2 E5/2 G4/1 v2')
    const after = undoable(doc, [
      { op: 'set_bar_notes', section: 'a', bar: 1, voice: 2, notes: 'E4/2 F4/2' },
    ])
    expect(line(after, 1)).toBe('C5/2 E5/2 E4/2 v2 F4/2 v2')
    const voice1 = undoable(doc, [
      { op: 'set_bar_notes', section: 'a', bar: 1, voice: 1, notes: 'D5/1' },
    ])
    expect(line(voice1, 1)).toBe('D5/1 G4/1 v2')
  })

  it('music ops set_bar_notes pads a short bar with rests', () => {
    const doc = undoable(newScore(), [
      { op: 'set_bar_notes', section: 'a', bar: 1, notes: 'C5/4 D5/8' },
    ])
    expect(line(doc, 1)).toBe('C5/4 D5/8 r/2 r/8')
  })

  it('music ops set_bar_notes refuses an overfull bar and says how many beats are free', () => {
    const failure = rejected(newScore(), [
      { op: 'set_bar_notes', section: 'a', bar: 1, notes: 'C5/4 | G4/4 B4/4 D5/4 C5/2' },
    ])
    expect(failure.reason).toBe('op_rejected')
    expect(failure.error).toContain('notes')
    expect(failure.error).toContain('bar 2')
    expect(failure.error).toContain('C5/2 needs 2 beats, 1 beat is free')
  })

  it('music ops set_bar_notes refuses a bad pitch, duration or mark with field, expected and got', () => {
    const doc = newScore()
    const bad = (notes: string) =>
      rejected(doc, [{ op: 'set_bar_notes', section: 'a', bar: 1, notes }]).error
    expect(bad('C5/4 H4/4')).toMatch(/notes, bar 1 note 2: expected .*note name.*got "H4\/4"/)
    expect(bad('C5/3')).toMatch(/notes, bar 1 note 1: expected a duration .*got "3"/)
    expect(bad('C5/4 dyn=loud')).toMatch(/notes, bar 1 note 1: expected .*dyn.*got "loud"/)
    expect(bad('C5/4 sparkle')).toMatch(/notes, bar 1 note 1: expected a mark .*got "sparkle"/)
    expect(bad('C5/4 | | D5/4')).toMatch(/notes, bar 2: expected notes .*got an empty bar/)
    expect(bad('dyn=p C5/4')).toMatch(/notes, bar 1: expected a note .*got "dyn=p"/)
    expect(bad('C5/8 t3:2 unit=8 D5/8')).toMatch(/tuplet/)
  })

  it('music ops set_bar_notes takes MIDI numbers as set_note and paste do', () => {
    const doc = newScore()
    const byName = undoable(doc, [
      { op: 'set_bar_notes', section: 'a', bar: 1, notes: 'C2/4 E4+G4/4 r/2' },
    ])
    const byNumber = undoable(doc, [
      { op: 'set_bar_notes', section: 'a', bar: 1, notes: '36/4 64+67/4 r/2' },
    ])
    expect(byNumber.sections[0]!.bars[0]!.notes).toEqual(byName.sections[0]!.bars[0]!.notes)
    // a mixed chord, and the refusal names both forms
    const mixed = undoable(doc, [{ op: 'set_bar_notes', section: 'a', bar: 1, notes: '60+E4/1' }])
    expect(mixed.sections[0]!.bars[0]!.notes.melody![0]).toMatchObject({ pitch: 60, chord: [64] })
    const bad = (notes: string) =>
      rejected(doc, [{ op: 'set_bar_notes', section: 'a', bar: 1, notes }]).error
    expect(bad('128/4')).toMatch(/expected a MIDI number 0-127 or a note name .*got "128\/4"/)
  })

  it("music ops set_bar_notes refuses text past the section's end", () => {
    const doc = newScore()
    const bars = doc.sections[0]!.bars.length
    const failure = rejected(doc, [
      {
        op: 'set_bar_notes',
        section: 'a',
        bar: bars,
        notes: 'C5/1 | D5/1',
      },
    ])
    expect(failure.error).toContain(`section a has ${bars} bars`)
  })

  it('music score text round-trips through set_bar_notes over the test fixtures', async () => {
    roundTrips(sample())
    for (const name of ['events.musicxml', 'directions.musicxml', 'openscore/lc6486443.mxl']) {
      const bytes = readFileSync(new URL(`./fixtures/musicxml/${name}`, import.meta.url))
      roundTrips((await importMusicXml(new Uint8Array(bytes))).doc)
    }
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
