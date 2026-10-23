// SPDX-License-Identifier: Apache-2.0
import { describe, expect, it } from 'vitest'
import { applyMusicOps, arrange, checkScore, type MusicDoc } from '../src'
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
