// SPDX-License-Identifier: Apache-2.0
// stretchRhythm keeps every score a readable file and loses nothing (docs/spec/music/format-ops.md, Song ops).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { newScore, parseMusicFile, serializeText, type MusicDoc } from '../src'
import { writeEvents } from '../src/file-text'
import { rejected, undoable } from './helpers'

const piece = (id: string): MusicDoc =>
  parseMusicFile(
    readFileSync(new URL(`../../music-library/library/pieces/${id}.gladmusic`, import.meta.url)),
  )
const score = (notes: string, ops: unknown[] = []): MusicDoc =>
  undoable(newScore(), [{ op: 'setBarNotes', section: 'a', bar: 1, notes }, ...ops])
const line = (doc: MusicDoc, bar: number) =>
  writeEvents(doc.sections[0]!.bars[bar - 1]!.notes.melody ?? [], 'C major')
const q = (pitch: number | null) => ({ pitch, dur: { base: 4 as const } })
const w = (pitch: number | null) => ({ pitch, dur: { base: 1 as const } })

describe('music ops stretchRhythm and the file', () => {
  it('music ops stretchRhythm results always open as a .gladmusic file', () => {
    // Ravel's Pavane, bar 7: a tempo change at tick 173 halves to the tick before 86.5
    const ravel = piece('classical-ravel-pavane')
    const section = ravel.sections[0]!.id
    const halved = undoable(ravel, [
      { op: 'stretchRhythm', factor: 0.5, section, bar: 7, toBar: 7 },
    ])
    expect(halved.sections[0]!.bars[6]!.tempoAt!.map((t) => t.at)).toEqual([72, 84, 86, 89])
    // five voices of 32nds in two bars merge into more events than a bar may hold
    const busy = 'C4/32 '.repeat(32).trim()
    const full = [busy, ...[2, 3, 4, 5].map((v) => `v${v}: ${busy}`)].join(' ')
    const crowded = score(`${full} | ${full}`)
    const before = serializeText(crowded)
    const failure = rejected(crowded, [
      { op: 'stretchRhythm', factor: 0.5, section: 'a', bar: 1, toBar: 2 },
    ])
    expect(failure.error).toMatch(/would not open as a score/)
    expect(serializeText(crowded)).toBe(before)
    // 33 tempo changes in each of two bars merge into more than 64
    const tempos = (odd: number) =>
      Array.from({ length: 33 }, (_, i) => ({ at: 2 + i * 4 + odd * 2, bpm: 60 + i }))
    const busyTempo = undoable(newScore(), [
      { op: 'setBar', section: 'a', bar: 1, tempoAt: tempos(0) },
      { op: 'setBar', section: 'a', bar: 2, tempoAt: tempos(1) },
    ])
    expect(rejected(busyTempo, [{ op: 'stretchRhythm', factor: 0.5 }]).error).toMatch(
      /would not open as a score/,
    )
  })

  it('music ops stretchRhythm refuses to split a two-note tremolo across a bar line', () => {
    expect(
      rejected(score('C4/2;trem=2,pair D4/2'), [{ op: 'stretchRhythm', factor: 2 }]).error,
    ).toMatch(/two-note tremolo/)
    // Grieg's Morning Mood, bar 86
    const grieg = piece('classical-grieg-morning')
    const section = grieg.sections[0]!.id
    expect(
      rejected(grieg, [{ op: 'stretchRhythm', factor: 2, section, bar: 86, toBar: 86 }]).error,
    ).toMatch(/two-note tremolo/)
  })

  it('music ops stretchRhythm never drops grace notes and refuses an overfull bar', () => {
    const graced = newScore()
    graced.sections[0]!.bars[0]!.notes.melody = [
      w(60),
      { pitch: 62, dur: { base: 8 }, grace: 'acciaccatura' },
    ]
    const doubled = undoable(graced, [{ op: 'stretchRhythm', factor: 2, section: 'a', bar: 1 }])
    const all = doubled.sections[0]!.bars.flatMap((b) => b.notes.melody ?? [])
    expect(all.filter((e) => e.grace).map((e) => [e.pitch, e.dur.base])).toEqual([[62, 4]])
    const overfull = newScore()
    overfull.sections[0]!.bars[0]!.notes.melody = [w(60), q(62)]
    expect(rejected(overfull, [{ op: 'stretchRhythm', factor: 2 }]).error).toMatch(
      /fuller than its time signature/,
    )
  })

  it('music ops stretchRhythm keeps onsets when halving an underfull bar', () => {
    const doc = newScore()
    doc.sections[0]!.bars[0]!.notes.melody = [q(60)]
    doc.sections[0]!.bars[1]!.notes.melody = [w(62)]
    const halved = undoable(doc, [{ op: 'stretchRhythm', factor: 0.5 }])
    expect(line(halved, 1)).toBe('C4/8 r/4. D4/2')
  })

  it('music ops stretchRhythm refuses to pad a bar inside a tied note', () => {
    const doc = score('C4/1~ | C4/1', [{ op: 'setBar', section: 'a', bar: 2, key: 'G major' }])
    expect(rejected(doc, [{ op: 'stretchRhythm', factor: 0.5 }]).error).toMatch(/tied/)
  })

  it('music ops stretchRhythm keeps written rests', () => {
    const doc = newScore()
    doc.sections[0]!.bars[0]!.notes.melody = [q(null), q(null), q(null), q(null)]
    const doubled = undoable(doc, [{ op: 'stretchRhythm', factor: 2, section: 'a', bar: 1 }])
    expect([line(doubled, 1), line(doubled, 2)]).toEqual(['r/2 r/2', 'r/2 r/2'])
    // a bar with no notes for the track stays without them
    expect(doubled.sections[0]!.bars[2]!.notes.melody).toBeUndefined()
  })

  it('music ops stretchRhythm refuses chords that round onto one beat across a bar line', () => {
    // E at bar 2 beat 4 lands on beat 4½ of the merged bar: the next beat is bar 3's F
    const doc = undoable(newScore(), [
      { op: 'setChord', section: 'a', bar: 2, beat: 4, symbol: 'E' },
    ])
    expect(rejected(doc, [{ op: 'stretchRhythm', factor: 0.5 }]).error).toMatch(/two chord symbols/)
  })

  it('music ops stretchRhythm scales a ramp that overlaps the range', () => {
    const doc = undoable(newScore(), [
      { op: 'setBar', section: 'a', bar: 1, ramp: { bpm: 60, bars: 2 } },
      { op: 'stretchRhythm', factor: 2, section: 'a', bar: 2, toBar: 2 },
    ])
    // the ramp still ends where the old bar 2 ends: bar 3
    expect(doc.sections[0]!.bars[0]!.ramp).toEqual({ bpm: 60, bars: 3 })
  })

  it('music ops stretchRhythm keeps voltas and pattern overrides on every new bar', () => {
    const doc = undoable(newScore(), [
      { op: 'setBar', section: 'a', bar: 2, ending: [2] },
      { op: 'setTrackPattern', track: 'bass', section: 'a', bar: 2, pattern: null },
      { op: 'stretchRhythm', factor: 2 },
    ])
    const bars = doc.sections[0]!.bars
    for (const b of [2, 3]) {
      expect(bars[b]!.ending).toEqual([2])
      expect(bars[b]!.patterns).toEqual({ bass: null })
    }
    expect(bars[1]!.ending).toBeUndefined()
    expect(bars[4]!.patterns).toBeUndefined()
  })
})
