// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import {
  MAX_BARS,
  applyMusicOps,
  arrange,
  checkScore,
  newScore,
  parseMusicFile,
  serialize,
  type ArrangedEvent,
  type MusicDoc,
} from '../src'
import { sample } from './helpers'

const events = (doc: MusicDoc, id: string) =>
  arrange(doc).tracks.find((t) => t.track.id === id)!.events

describe('music arrange', () => {
  it('music sample has 27 bars and lasts the reference length within a beat', () => {
    const arrangement = arrange(sample())
    expect(arrangement.bars).toHaveLength(27)
    expect(arrangement.totalBeats).toBe(108)
    expect(arrangement.secondsPerBeat).toBeCloseTo(0.625)
  })

  it('music arrange arpeggio never plays the same pitch twice in its pool', () => {
    // C G Am F with the default arp (root at or above D4, chord tones at or above A4)
    const doc = newScore()
    doc.sections[0]!.bars = ['C', 'G', 'Am', 'F'].map((symbol) => ({
      chords: [{ beat: 1, symbol }],
      notes: {},
    }))
    const arp = events(doc, 'arp')
    const bar = (i: number) => arp.filter((e) => e.bar === i).map((e) => e.pitches[0])
    // the root moves down an octave when it would double a chord tone
    expect(bar(0)).toEqual([60, 72, 76, 79, 76, 72, 76, 79])
    expect(bar(1)).toEqual([67, 71, 74, 79, 74, 71, 74, 79])
    expect(bar(2)).toEqual([57, 69, 72, 76, 72, 69, 72, 76])
    expect(bar(3)).toEqual([65, 69, 72, 77, 72, 69, 72, 77])
    for (let i = 0; i < 4; i++)
      for (let k = 1; k < 8; k++) expect(bar(i)[k]).not.toBe(bar(i)[k - 1])
    // on a flute (C4 and up) A3 is out of range, so the Am root goes up an octave instead
    doc.tracks.find((t) => t.id === 'arp')!.instrument.preset = 'flute'
    const flute = events(doc, 'arp').filter((e) => e.bar === 2)
    expect(flute.map((e) => e.pitches[0])).toEqual([81, 69, 72, 76, 72, 69, 72, 76])
  })

  it('music arrange expands auto tracks from chords and patterns', () => {
    const doc = sample()
    const pad = events(doc, 'pad')
    // one pad per chord, the reference voicings: D = A3 D4 F#4, G = B3 D4 G4
    expect(pad.slice(0, 2).map((e) => [e.start, e.dur, e.pitches])).toEqual([
      [0, 4, [57, 62, 66]],
      [4, 4, [59, 62, 67]],
    ])
    // the final D lasts two bars, held through the bar without a chord
    expect(pad.at(-1)).toMatchObject({ start: 100, dur: 8, pitches: [57, 62, 66] })
    // arpeggio: root + 24 then the voicing an octave up, order 0 1 2 3 2 1 2 3
    const arp = events(doc, 'arp')
    expect(arp.slice(0, 8).map((e) => e.pitches[0])).toEqual([62, 69, 74, 78, 74, 69, 74, 78])
    expect(arp.slice(0, 2).map((e) => e.vel)).toEqual([1, 0.78])
    expect(arp.filter((e) => e.start >= 100)).toHaveLength(16)
    // bass: silent in the intro, the reference rhythm in A; the G/A bar halves it
    const bass = events(doc, 'bass')
    expect(bass[0]).toMatchObject({ start: 8, dur: 1.5, pitches: [38] })
    expect(bass.slice(0, 4).map((e) => [e.start, e.pitches[0]])).toEqual([
      [8, 38],
      [9.5, 38],
      [10, 38],
      [11, 45],
    ])
    expect(
      bass.filter((e) => e.start >= 96 && e.start < 100).map((e) => [e.start, e.pitches[0]]),
    ).toEqual([
      [96, 43],
      [97.5, 43],
      [98, 45],
      [99.5, 45],
    ])
    // kick: busy in B (a third hit), one hit at the ending, none in the last bar
    const kick = events(doc, 'kick')
    expect(kick.filter((e) => e.start >= 40 && e.start < 44).map((e) => e.start)).toEqual([
      40, 42, 42.5,
    ])
    expect(kick.filter((e) => e.start >= 100).map((e) => [e.start, e.vel])).toEqual([[100, 0.909]])
    expect(events(doc, 'hat').filter((e) => e.start < 8)).toHaveLength(0)
    // a silenced section stays silent; an unknown chord silences the accompaniment there
    const changed = applyMusicOps(doc, [
      { op: 'set_track_pattern', track: 'pad', section: 'a', pattern: null },
    ])
    if ('failure' in changed) throw new Error('rejected')
    expect(events(changed.doc, 'pad').filter((e) => e.start >= 8 && e.start < 40)).toHaveLength(0)
  })

  it('music arrange joins tied notes across a bar line', () => {
    const melody = events(sample(), 'melody')
    // A' ends on D5 held for two bars: two tied whole notes
    expect(melody.at(-1)).toMatchObject({ start: 100, dur: 8, pitches: [74] })
    // B's last note is a half tied to an eighth: 2.5 beats
    expect(melody.find((e) => e.start === 69.5)).toMatchObject({ dur: 2.5, pitches: [76] })
    // the low melody plays only in A'
    expect(events(sample(), 'low')[0]).toMatchObject({ start: 72, pitches: [66] })
  })

  it('music arrange preserves harmony changes from unsorted chord entries', () => {
    const doc = newScore()
    doc.sections[0]!.bars = [
      {
        chords: [
          { beat: 3, symbol: 'G' },
          { beat: 1, symbol: 'C' },
        ],
        notes: {},
      },
    ]
    const parsed = parseMusicFile(serialize(doc))
    const before = structuredClone(parsed)
    expect(checkScore(parsed)).toEqual([])
    const arrangement = arrange(parsed)
    expect(arrangement.chords.map((s) => [s.start, s.end, s.chord?.symbol])).toEqual([
      [0, 2, 'C'],
      [2, 4, 'G'],
    ])
    expect(
      arrangement.tracks
        .find((t) => t.track.id === 'pad')!
        .events.map((e) => [e.start, e.dur, e.pitches]),
    ).toEqual([
      [0, 2, [60, 64, 67]],
      [2, 2, [59, 62, 67]],
    ])
    expect(parsed).toEqual(before)
  })

  it('music arrange drops a tie across an underfull bar without moving the next note', () => {
    const doc = newScore()
    doc.sections[0]!.bars = [
      { notes: { melody: [{ pitch: 60, dur: { base: 4 }, tie: true }] } },
      { notes: { melody: [{ pitch: 60, dur: { base: 1 } }] } },
    ]
    const parsed = parseMusicFile(serialize(doc))
    expect(checkScore(parsed).map((issue) => issue.code)).toContain('bar-underfull')
    expect(events(parsed, 'melody')).toEqual([
      { start: 0, dur: 1, pitches: [60], vel: 1, bar: 0 },
      { start: 4, dur: 4, pitches: [60], vel: 1, bar: 1 },
    ])
  })

  it('music arrange keeps the sample bass events unchanged', () => {
    // Morning Light's four-hit rhythm in bars 3-24, then the G/A split bar.
    const roots = [
      38, 45, 47, 42, 43, 38, 43, 45, 47, 43, 38, 45, 47, 43, 40, 45, 38, 45, 47, 42, 43, 38,
    ]
    const expected: ArrangedEvent[] = roots.flatMap((root, i) => {
      const bar = i + 2
      return [
        { start: bar * 4, dur: 1.5, pitches: [root], vel: 1, bar },
        { start: bar * 4 + 1.5, dur: 0.5, pitches: [root], vel: 1, bar },
        { start: bar * 4 + 2, dur: 1, pitches: [root], vel: 1, bar },
        { start: bar * 4 + 3, dur: 1, pitches: [root + 7], vel: 1, bar },
      ]
    })
    expected.push(
      { start: 96, dur: 1.5, pitches: [43], vel: 1, bar: 24 },
      { start: 97.5, dur: 0.5, pitches: [43], vel: 1, bar: 24 },
      { start: 98, dur: 1.5, pitches: [45], vel: 1, bar: 24 },
      { start: 99.5, dur: 0.5, pitches: [45], vel: 1, bar: 24 },
    )
    expect(events(sample(), 'bass')).toEqual(expected)
  })

  it('music arrange preserves bass hits from earlier repetitions and mid-bar chords', () => {
    const doc = newScore()
    doc.sections[0]!.bars = [
      { chords: [{ beat: 3, symbol: 'C' }], notes: {} },
      { notes: {} },
      { notes: {} },
    ]
    doc.tracks.find((t) => t.id === 'bass')!.pattern = {
      role: 'bass',
      low: 36,
      hits: [
        { beat: 0, dur: 1, interval: 0 },
        { beat: 6, dur: 1, interval: 7 },
        { beat: 9, dur: 1, interval: 12 },
      ],
    }
    expect(events(parseMusicFile(serialize(doc)), 'bass')).toEqual([
      { start: 2, dur: 1, pitches: [36], vel: 1, bar: 0 },
      { start: 6, dur: 1, pitches: [36], vel: 1, bar: 1 },
      { start: 8, dur: 1, pitches: [43], vel: 1, bar: 2 },
      { start: 10, dur: 1, pitches: [36], vel: 1, bar: 2 },
      { start: 11, dur: 1, pitches: [48], vel: 1, bar: 2 },
    ])
  })

  it('music arrange traverses bass patterns linearly for a long sustained chord', () => {
    const doc = newScore()
    doc.sections = Array.from({ length: 16 }, (_, i) => ({
      id: `s${i}`,
      name: `Section ${i}`,
      bars: Array.from({ length: MAX_BARS }, () => ({ notes: {} })),
    }))
    doc.sections[0]!.bars[0]!.chords = [{ beat: 1, symbol: 'C' }]
    doc.form = doc.sections.map((s) => s.id)
    const parsed = parseMusicFile(serialize(doc))
    const pattern = parsed.tracks.find((t) => t.id === 'bass')!.pattern!
    if (pattern.role !== 'bass') throw new Error('expected the default bass pattern')
    const iterate = pattern.hits[Symbol.iterator].bind(pattern.hits)
    let repetitions = 0
    // Count real pattern traversals without depending on machine speed.
    pattern.hits[Symbol.iterator] = () => {
      repetitions++
      return iterate()
    }
    const arrangement = arrange(parsed)
    const bass = arrangement.tracks.find((t) => t.track.id === 'bass')!.events
    expect(arrangement.bars).toHaveLength(doc.sections.length * MAX_BARS)
    expect(arrangement.chords).toHaveLength(1)
    expect(bass).toHaveLength(arrangement.bars.length * pattern.hits.length)
    expect(bass[0]).toMatchObject({ start: 0, dur: 1.5, pitches: [48], bar: 0 })
    expect(bass.at(-1)).toMatchObject({
      start: arrangement.totalBeats - 1,
      dur: 1,
      pitches: [55],
      bar: arrangement.bars.length - 1,
    })
    expect(repetitions).toBeLessThanOrEqual(arrangement.bars.length * 2)
  })

  it('music check reports underfull bars, unknown chords and notes out of range', () => {
    const doc = sample()
    expect(checkScore(doc)).toEqual([])
    doc.sections[1]!.bars[0]!.notes.melody!.pop()
    doc.sections[1]!.bars[1]!.chords = [{ beat: 1, symbol: 'Q7' }]
    doc.sections[1]!.bars[2]!.notes.melody![0]!.pitch = 120
    doc.tracks[0]!.instrument.params.index = 99
    const codes = checkScore(doc).map((i) => [i.code, i.bar ?? null])
    expect(codes).toEqual([
      ['bar-underfull', 1],
      ['unknown-chord', 2],
      ['out-of-range', 3],
      ['param-range', null],
    ])
  })
})
