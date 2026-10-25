// SPDX-License-Identifier: Apache-2.0
// The one score (docs/spec/music.md, One score): every track on a staff, the
// accompaniment from the arranger, the drums on one percussion staff, the form written once.
import { describe, expect, it } from 'vitest'
import {
  applyMusicOps,
  durationTicks,
  newScore,
  parseMusicFile,
  type MusicDoc,
} from '@gladoffice/music-core'
import sample from '../../../fixtures/music/morning-light.gladmusic?raw'
import { fullScore, layoutScore } from '../src/full-score'
import { MARGIN } from '../src/layout'
import type { StaffEvent } from '../src/staff-events'

const doc = () => parseMusicFile(sample)
/** a bar as [pitches or "r", 16ths] pairs */
const bar = (events: StaffEvent[]) =>
  events.map((e) => [
    e.perc ? e.perc.join('+') : (e.pitches ?? 'r'),
    (16 / e.dur.base) * (e.dur.dots ? 1.5 : 1),
    ...(e.tie ? ['~'] : []),
  ])
const staff = (score: ReturnType<typeof fullScore>, id: string) =>
  score.staves.find((s) => s.id === id)!

// the timeline: Intro is bars 0-1, A 2-9, B 10-17, A' 18-26
const A1 = 2
const B1 = 10
const A2 = 18

describe('music full score', () => {
  it("music full score expands auto tracks into staves with the arranger's pitches", () => {
    const score = fullScore(doc())
    expect(score.bars).toHaveLength(27)
    expect(score.staves.map((s) => [s.id, s.clef])).toEqual([
      ['melody', 'treble'],
      ['low', 'treble'],
      ['pad', 'treble'],
      ['arp', 'treble'],
      ['bass', 'bass'],
      ['drums', 'percussion'],
    ])
    // notes tracks as written
    expect(bar(staff(score, 'melody').bars[A1]!)).toEqual([
      [[78], 4],
      [[76], 2],
      [[74], 2],
      [[69], 4],
      [[74], 4],
    ])
    // the pad holds the D chord, voiced from A3
    expect(bar(staff(score, 'pad').bars[A1]!)).toEqual([[[57, 62, 66], 16]])
    // the arpeggio: root, then the chord an octave up, in eighths
    expect(bar(staff(score, 'arp').bars[A1]!).map(([p]) => p)).toEqual([
      [62],
      [69],
      [74],
      [78],
      [74],
      [69],
      [74],
      [78],
    ])
    // the bass rhythm, a fifth on beat 4
    expect(bar(staff(score, 'bass').bars[A1]!)).toEqual([
      [[38], 6],
      [[38], 2],
      [[38], 4],
      [[45], 4],
    ])
    // two chords in a bar: G for two beats then A
    expect(bar(staff(score, 'bass').bars[A2 + 6]!)).toEqual([
      [[43], 6],
      [[43], 2],
      [[45], 6],
      [[45], 2],
    ])
  })

  it('music full score merges drums onto one percussion staff', () => {
    const score = fullScore(doc())
    expect(score.staves.filter((s) => s.kind === 'drums')).toHaveLength(1)
    expect(score.staves.some((s) => ['kick', 'snare', 'hat'].includes(s.id))).toBe(false)
    expect(bar(staff(score, 'drums').bars[A1]!)).toEqual([
      ['f/4+g/5/x2', 2],
      ['g/5/x2', 2],
      ['c/5+g/5/x2', 2],
      ['g/5/x2', 2],
      ['f/4+g/5/x2', 2],
      ['g/5/x2', 2],
      ['c/5+g/5/x2', 2],
      ['g/5/x2', 2],
    ])
    // B is busier: an extra kick on the "and" of beat 3
    expect(bar(staff(score, 'drums').bars[B1]!)[5]).toEqual(['f/4+g/5/x2', 2])
  })

  it('music full score respects silenced bars and ties held chords', () => {
    const score = fullScore(doc())
    // the intro has no bass and no drums: whole-bar rests
    for (const id of ['bass', 'drums']) expect(bar(staff(score, id).bars[0]!)).toEqual([['r', 16]])
    // the ending: one kick, then nothing
    expect(bar(staff(score, 'drums').bars[A2 + 7]!)).toEqual([
      ['f/4', 4],
      ['r', 12],
    ])
    expect(bar(staff(score, 'drums').bars[A2 + 8]!)).toEqual([['r', 16]])
    // the last D is held for two bars: a whole chord tied to the next
    expect(bar(staff(score, 'pad').bars[A2 + 7]!)).toEqual([[[57, 62, 66], 16, '~']])
    expect(bar(staff(score, 'pad').bars[A2 + 8]!)).toEqual([[[57, 62, 66], 16]])
    // a silenced section stays silent
    const silenced = applyMusicOps(doc(), [
      { op: 'set_track_pattern', track: 'pad', section: 'b', pattern: null },
    ]) as { doc: MusicDoc }
    expect(bar(fullScore(silenced.doc).staves.find((s) => s.id === 'pad')!.bars[B1]!)).toEqual([
      ['r', 16],
    ])
  })

  it('music full score follows the form, repeats written out', () => {
    const repeated = applyMusicOps(doc(), [{ op: 'set_form', form: ['intro', 'a', 'a'] }]) as {
      doc: MusicDoc
    }
    const score = fullScore(repeated.doc)
    expect(score.bars).toHaveLength(18)
    expect(score.bars[10]).toMatchObject({ section: { id: 'a' }, bar: 1, pass: 1 })
  })

  it('music score splits auto tracks at changing bar lengths', () => {
    const doc = newScore()
    doc.schema = 2
    doc.sections[0]!.bars = [
      { notes: {}, partial: 48, chords: [{ beat: 1, symbol: 'C' }] },
      { notes: {}, timeSig: [3, 4] },
      { notes: {}, timeSig: [4, 4] },
    ]
    const score = fullScore(doc)
    expect(score.bars.map((b) => b.beats)).toEqual([1, 3, 4])
    for (const staff of score.staves)
      expect(
        staff.bars.map((events) => events.reduce((sum, e) => sum + durationTicks(e.dur), 0)),
      ).toEqual([48, 144, 192])
    expect(score.staves.find((s) => s.id === 'pad')!.bars[0]![0]!.tie).toBe(true)
    expect(
      layoutScore(doc, 900)
        .flatMap((s) => s.spec.bars)
        .map((b) => b.ticks),
    ).toEqual([48, 144, 192])
  })

  it("music score draws auto tracks with the arranger's pitches at each written bar's first pass", () => {
    const repeated = applyMusicOps(doc(), [{ op: 'set_form', form: ['intro', 'a', 'a', 'b'] }]) as {
      doc: MusicDoc
    }
    const timeline = fullScore(repeated.doc)
    const systems = layoutScore(repeated.doc, 1100)
    const bars = systems.flatMap((s) => s.spec.bars)
    // the form is written once: every section's bars, A' included though the form skips it
    expect(bars).toHaveLength(27)
    const pad = systems[0]!.spec.staves.findIndex((st) => st.track === 'pad')
    expect(systems[0]!.spec.staves[pad]!.light).toBe(true)
    // A's first bar shows what its first pass (timeline bar 2) plays
    const a1 = bars.findIndex((b) => b.section === 'a' && b.bar === 1)
    expect(bar(bars[a1]!.events[pad]!)).toEqual(bar(staff(timeline, 'pad').bars[2]!))
    // A' is never played: rests
    const skipped = bars.find((b) => b.section === bars.at(-1)!.section)!
    expect(skipped.events[pad]!.every((e) => e.pitches === null)).toBe(true)
  })

  it('music score hides accompaniment when the toggle is off', () => {
    const systems = layoutScore(doc(), 1100, false)
    expect(systems[0]!.spec.staves.map((st) => st.track)).toEqual(['melody', 'low'])
    expect(systems[0]!.spec.staves.some((st) => st.light)).toBe(false)
  })

  it('music score fits every system in the page', () => {
    for (const width of [1100, 900, 640]) {
      const systems = layoutScore(doc(), width)
      expect(systems.reduce((n, s) => n + s.bars.length, 0)).toBe(27)
      for (const s of systems) {
        expect(s.spec.width).toBeLessThanOrEqual(width)
        const last = s.spec.bars.at(-1)!
        expect(last.x + last.width).toBeLessThanOrEqual(width - MARGIN + 0.5)
        expect(s.spec.staves.map((st) => st.track)).toEqual([
          'melody',
          'low',
          'pad',
          'arp',
          'bass',
          'drums',
        ])
      }
    }
  })
})
