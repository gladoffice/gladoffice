// SPDX-License-Identifier: Apache-2.0
// Hum to score at its edges (docs/spec/music/hum.md): the count-in, the ends of a phrase, the
// tempo and meter at the insertion bar, the destination and the longest take.
import { beforeAll, describe, expect, it } from 'vitest'
import { applyMusicOps, arrange, loadLateOps } from '../../src'
import { newScore, type MusicDoc, type NoteEvent } from '../../src/model'
import {
  hearHum,
  humInsertOps,
  humSetting,
  humTargetError,
  MAX_HUM_SECONDS,
  writeHum,
  type HumNote,
} from '../../src/hum'
import { synthHum } from './synth-hum'

beforeAll(loadLateOps)

const quarters = (...ps: number[]): NoteEvent[][] => [
  ps.map((pitch) => ({ pitch, dur: { base: 4 } })),
]
const rest = (n: number): NoteEvent[] =>
  Array.from({ length: n }, () => ({ pitch: null, dur: { base: 4 } }))

describe('hum edges', () => {
  it('hum setting counts in at the tempo in force at the bar', () => {
    const doc = newScore('t')
    // a change to 90 in the middle of bar 1
    doc.sections[0]!.bars[0]!.tempoAt = [{ at: 96, bpm: 90 }]
    expect(humSetting(doc, { section: 'a', bar: 2 }).bpm).toBe(90)
    // a completed ramp ends at its target
    const ramped = newScore('t')
    ramped.sections[0]!.bars[0]!.ramp = { bpm: 60, bars: 1 }
    expect(humSetting(ramped, { section: 'a', bar: 2 }).bpm).toBe(60)
    // a stored tempo out of range counts in at the tempo the score plays at
    const zero = newScore('t')
    zero.global.bpm = 0
    expect(humSetting(zero, { section: 'a', bar: 1 }).bpm).toBeGreaterThan(0)
  })

  it('hum counts in at the tempo playback starts a ramp with', () => {
    const doc = newScore('t')
    doc.global.bpm = 20
    doc.sections[0]!.bars[0]!.ramp = { bpm: 300, bars: 1 }
    const played = 60 / arrange(doc).tempo[0]!.spb
    expect(humSetting(doc, { section: 'a', bar: 1 }).bpm).toBeCloseTo(played, 6)
    expect(played).toBeGreaterThan(20)
  })

  it('hum insert pads only to the end of the bar the melody ends in', () => {
    // one quarter into a last bar shortened to one quarter: no bar added for the take's rests
    const short = newScore('t')
    const bars = short.sections[0]!.bars
    bars[bars.length - 1]!.partial = 48
    const one = humInsertOps(short, [[{ pitch: 60, dur: { base: 4 } }, ...rest(3)]], {
      section: 'a',
      bar: bars.length,
      track: 'melody',
    })
    expect(one.filter((o) => (o as { op: string }).op === 'addBar')).toHaveLength(0)
    // seven quarters fill a 4/4 and a 3/4 bar: the next bar's note stays
    const doc = newScore('t')
    doc.sections[0]!.bars[1]!.timeSig = [3, 4]
    doc.sections[0]!.bars[2]!.timeSig = [4, 4]
    doc.sections[0]!.bars[2]!.notes.melody = [{ pitch: 79, dur: { base: 1 } }]
    const seven = [...quarters(60, 62, 64, 65), [...quarters(67, 65, 64)[0]!, ...rest(1)]]
    const r = applyMusicOps(
      doc,
      humInsertOps(doc, seven, { section: 'a', bar: 1, track: 'melody' }),
    )
    if ('failure' in r) throw new Error(r.failure.error)
    expect(r.doc.sections[0]!.bars[2]!.notes.melody).toEqual([{ pitch: 79, dur: { base: 1 } }])
    expect(r.doc.sections[0]!.bars).toHaveLength(doc.sections[0]!.bars.length)
  })

  it('hum insert adds the bars a shorter bar cannot hold', () => {
    const doc: MusicDoc = newScore('t')
    const bars = doc.sections[0]!.bars
    bars[bars.length - 1]!.timeSig = [3, 4]
    const at = bars.length - 1
    const melody = [...quarters(60, 62, 64, 65), ...quarters(67, 65, 64, 62)]
    const r = applyMusicOps(
      doc,
      humInsertOps(doc, melody, { section: 'a', bar: at, track: 'melody' }),
    )
    if ('failure' in r) throw new Error(r.failure.error)
    const written = r.doc.sections[0]!.bars.slice(at - 1).flatMap((b) => b.notes.melody ?? [])
    expect(written.filter((e) => e.pitch !== null).map((e) => e.pitch)).toEqual([
      60, 62, 64, 65, 67, 65, 64, 62,
    ])
  })

  it('hum target is checked before any audio is heard', () => {
    const doc = newScore('t')
    expect(humTargetError(doc, { section: 'a', bar: 1, track: 'melody' })).toBeUndefined()
    expect(humTargetError(doc, { section: 'missing', bar: 1, track: 'melody' })).toMatch(/section/)
    expect(humTargetError(doc, { section: 'a', bar: 99, track: 'melody' })).toMatch(/bar 99/)
    expect(humTargetError(doc, { section: 'a', bar: 1, track: 'nope' })).toMatch(/notes track/)
  })

  it('hum ignores sound before the count-in ends', () => {
    // a long reference hum in the count-in (F#), then a phrase in C major from the downbeat
    const note = (start: number, end: number, midi: number): HumNote => ({
      start,
      end,
      midi,
      cents: 0,
    })
    const notes = [
      note(0, 1.8, 66),
      ...[60, 62, 64, 65, 67, 65, 64, 62, 60].map((m, i) => note(2 + i * 0.5, 2.4 + i * 0.5, m)),
    ]
    const r = writeHum({ notes }, { bpm: 120, timeSig: [4, 4], downbeat: 2 })
    expect(r.sungKey).toBe('C major')
    expect(r.notes[0]!.midi).toBe(60)
  })

  it('hum keeps a short first note an octave from its only neighbour', () => {
    // a 125 ms C5 pickup, a breath, then a long C4
    const hum = synthHum(
      [
        { midi: 72, beats: 0.5 },
        { midi: null, beats: 0.5 },
        { midi: 60, beats: 4 },
      ],
      240,
    )
    const { notes } = hearHum(hum.samples, hum.sampleRate)
    expect(notes.map((n) => n.midi)).toEqual([72, 60])
  })

  it('hum refuses a time signature it cannot write', () => {
    const notes: HumNote[] = [{ start: 0, end: 0.5, midi: 60, cents: 0 }]
    expect(() => writeHum({ notes }, { timeSig: [4, 0] })).toThrow(/not a time signature/)
  })

  it('hum refuses audio longer than its limit', () => {
    const rate = 8000
    expect(() => hearHum(new Float32Array((MAX_HUM_SECONDS + 1) * rate), rate)).toThrow(
      /longer than/,
    )
  })
})
