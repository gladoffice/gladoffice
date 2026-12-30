// SPDX-License-Identifier: Apache-2.0
// Hum to score › Insert, and the transcribeAudio op (docs/spec/music/hum.md).
import { beforeAll, describe, expect, it } from 'vitest'
import { applyMusicOps, audioTranscribeOp, loadLateOps, sentAloneFailure } from '../../src'
import { durationTicks, newScore, type MusicDoc, type NoteEvent } from '../../src/model'
import { humInsertOps, humSetting, transcribeOps } from '../../src/hum'
import { ODE, synthHum } from './synth-hum'

beforeAll(loadLateOps)

const pitches = (doc: MusicDoc, bar: number) =>
  (doc.sections[0]!.bars[bar - 1]!.notes.melody ?? []).map((e) => e.pitch)

const bar = (...ps: (number | null)[]): NoteEvent[] =>
  ps.map((pitch) => ({ pitch, dur: { base: 4 } }))

describe('hum insert', () => {
  it('hum inserts the melody from the bar in one batch and adds the bars it needs', () => {
    const doc = newScore('t')
    const bars = [
      bar(60, 62, 64, 65),
      bar(67, null, 67, null),
      bar(69, 69, 69, 69),
      bar(72, null, null, null),
    ]
    const ops = humInsertOps(doc, [...bars, bar(null, null, null, null)], {
      section: 'a',
      bar: 3,
      track: 'melody',
    })
    // 4 bars from bar 3 of 4: two bars added, the trailing bar of rests left out
    expect(ops.filter((o) => (o as { op: string }).op === 'addBar')).toHaveLength(2)
    const r = applyMusicOps(doc, ops)
    if ('failure' in r) throw new Error(r.failure.error)
    expect(r.doc.sections[0]!.bars).toHaveLength(6)
    expect(pitches(r.doc, 2)).toEqual([])
    expect(pitches(r.doc, 3)).toEqual([60, 62, 64, 65])
    expect(pitches(r.doc, 6)[0]).toBe(72)
  })

  it('hum insert leaves the bars before the first note as they are', () => {
    const doc = applyMusicOps(newScore('t'), [
      { op: 'setBarNotes', section: 'a', bar: 1, notes: 'C4/1 | D4/1 | E4/1 | F4/1' },
    ])
    if ('failure' in doc) throw new Error(doc.failure.error)
    // two bars and a beat of silence, then the melody
    const ops = humInsertOps(
      doc.doc,
      [bar(null, null, null, null), bar(null, null, null, null), bar(null, 67, 69, 71)],
      { section: 'a', bar: 1, track: 'melody' },
    )
    const paste = ops.find((o) => (o as { op: string }).op === 'paste') as { bar: number }
    expect(paste.bar).toBe(3)
    const r = applyMusicOps(doc.doc, ops)
    if ('failure' in r) throw new Error(r.failure.error)
    expect(pitches(r.doc, 1)).toEqual([60])
    expect(pitches(r.doc, 2)).toEqual([62])
    expect(pitches(r.doc, 3)).toEqual([null, 67, 69, 71])
    expect(pitches(r.doc, 4)).toEqual([65])
    // from the last bar, a whole bar of silence leaves it too: the note goes to an added bar
    const late = humInsertOps(doc.doc, [bar(null, null, null, null), bar(60, null, null, null)], {
      section: 'a',
      bar: 4,
      track: 'melody',
    })
    const lateResult = applyMusicOps(doc.doc, late)
    if ('failure' in lateResult) throw new Error(lateResult.failure.error)
    expect(lateResult.doc.sections[0]!.bars).toHaveLength(5)
    expect(pitches(lateResult.doc, 4)).toEqual([65])
    // (a quarter, then the rest of the bar as one dotted half rest)
    expect(pitches(lateResult.doc, 5)).toEqual([60, null])
    // nothing but silence writes nothing
    expect(
      humInsertOps(doc.doc, [bar(null, null, null, null)], {
        section: 'a',
        bar: 1,
        track: 'melody',
      }),
    ).toEqual([])
  })

  it('hum insert after a bar off the 64th grid starts the melody on the nearest 64th', () => {
    // Codex r3, 2026-12-04: 144 ticks of silence over a 100-tick pickup left 44, which rests
    // wrote as 42; 45 is the nearest 64th
    const doc = newScore('t')
    doc.sections[0]!.bars[0]!.partial = 100
    const take: NoteEvent[] = [
      { pitch: null, dur: { base: 2 } },
      { pitch: null, dur: { base: 4 } },
      { pitch: 60, dur: { base: 4 } },
    ]
    const ops = humInsertOps(doc, [take], { section: 'a', bar: 1, track: 'melody' })
    const r = applyMusicOps(doc, ops)
    if ('failure' in r) throw new Error(r.failure.error)
    const events = r.doc.sections[0]!.bars[1]!.notes.melody!
    const at = events.findIndex((e) => e.pitch === 60)
    expect(events.slice(0, at).reduce((sum, e) => sum + durationTicks(e.dur), 0)).toBe(45)
    expect(events.reduce((sum, e) => sum + durationTicks(e.dur), 0)).toBe(192)
  })

  it('hum insert keeps a note tied across the bar line', () => {
    const doc = newScore('t')
    const tied: NoteEvent[][] = [
      [
        { pitch: 60, dur: { base: 2, dots: 1 } },
        { pitch: 62, dur: { base: 4 }, tie: true },
      ],
      [
        { pitch: 62, dur: { base: 4 } },
        { pitch: 64, dur: { base: 2, dots: 1 } },
      ],
    ]
    const r = applyMusicOps(doc, humInsertOps(doc, tied, { section: 'a', bar: 1, track: 'melody' }))
    if ('failure' in r) throw new Error(r.failure.error)
    expect(r.doc.sections[0]!.bars[0]!.notes.melody![1]).toMatchObject({ pitch: 62, tie: true })
    expect(pitches(r.doc, 2)).toEqual([62, 64])
  })

  it("hum takes the metronome from the bar's tempo, time and key", () => {
    const doc = newScore('t')
    doc.sections[0]!.bars[1]!.tempo = 132
    doc.sections[0]!.bars[1]!.timeSig = [3, 4]
    doc.sections[0]!.bars[1]!.key = 'F major'
    expect(humSetting(doc, { section: 'a', bar: 1 })).toEqual({
      bpm: 100,
      timeSig: [4, 4],
      key: 'C major',
    })
    expect(humSetting(doc, { section: 'a', bar: 3 })).toEqual({
      bpm: 132,
      timeSig: [3, 4],
      key: 'F major',
    })
  })

  it('transcribeAudio writes a hummed file into the score, in the score key', () => {
    const doc = newScore('t')
    const hum = synthHum(ODE.slice(0, 15), 100, { wave: 'saw', vibrato: 30 })
    const op = audioTranscribeOp([
      {
        op: 'transcribeAudio',
        file: 'hum.wav',
        section: 'a',
        bar: 1,
        toKey: true,
        bpm: 100,
        downbeat: hum.downbeat,
      },
    ])!
    expect(op).toBeTruthy()
    const { ops, result } = transcribeOps(doc, op, hum.samples, hum.sampleRate)
    // sung in D major, written in the score's C major
    expect(result.key).toBe('C major')
    const r = applyMusicOps(doc, ops)
    if ('failure' in r) throw new Error(r.failure.error)
    expect(pitches(r.doc, 1)).toEqual([64, 64, 65, 67])
    expect(pitches(r.doc, 2)).toEqual([67, 65, 64, 62])
  })

  it('transcribeAudio hears legato eighths at its metronome tempo', () => {
    // one breath at one level: D4 for two beats, F#4 and A4 as eighths at 220 BPM, F#4 for two
    const sampleRate = 16000
    const beat = 60 / 220
    const parts: [number, number][] = [
      [62, 2 * beat],
      [66, beat / 2],
      [69, beat / 2],
      [66, 2 * beat],
    ]
    const samples = new Float32Array(Math.ceil(5 * beat * sampleRate))
    let at = 0
    let phase = 0
    for (const [midi, seconds] of parts) {
      const f = 440 * 2 ** ((midi - 69) / 12)
      for (let k = 0; k < seconds * sampleRate; k++, at++) {
        phase += (2 * Math.PI * f) / sampleRate
        samples[at] = 0.5 * Math.sin(phase)
      }
    }
    const doc = newScore('t')
    const op = { op: 'transcribeAudio' as const, file: 'x.wav', section: 'a', bar: 1, bpm: 220 }
    const heard = (o: typeof op & { downbeat?: number }) =>
      transcribeOps(doc, o, samples, sampleRate).result.quantized.map((n) => n.midi)
    expect(heard({ ...op, downbeat: 0 })).toEqual([62, 66, 69, 66])
    // without the downbeat the metronome's tempo is not known: 200 ms folds the eighths
    expect(heard(op)).not.toContain(69)
  })

  it('transcribeAudio is refused when no host read its file', () => {
    const r = applyMusicOps(newScore('t'), [
      { op: 'transcribeAudio', file: 'hum.wav', section: 'a', bar: 1 },
    ])
    expect('failure' in r && r.failure.error).toContain('transcribeAudio alone with an audio file')
    expect(
      audioTranscribeOp([
        { op: 'transcribeAudio', file: 'x.wav', section: 'a', bar: 1 },
        { op: 'addBar', section: 'a' },
      ]),
    ).toBeUndefined()
  })

  it('sentAloneFailure names the first op sent alone in a batch', () => {
    const take = { op: 'transcribeAudio', file: 'x.wav', section: 'a', bar: 1 }
    const score = { op: 'importScore', file: 'x.mid' }
    // Codex r2, 2026-12-04: the panel named transcribeAudio at 1, the command line importScore at 0
    expect(sentAloneFailure([score, take])).toEqual({
      index: 0,
      op: 'importScore',
      reason: 'op_rejected',
      error: 'Send importScore alone with a score file.',
    })
    expect(sentAloneFailure([{ op: 'addBar', section: 'a' }, take])).toMatchObject({
      index: 1,
      op: 'transcribeAudio',
      error: 'Send transcribeAudio alone with an audio file.',
    })
    // by any of its names
    expect(sentAloneFailure([{ op: 'detect_tempo' }, take])).toMatchObject({
      index: 0,
      op: 'detectTempo',
    })
    expect(sentAloneFailure([take])).toBeUndefined()
    expect(sentAloneFailure([{ op: 'addBar', section: 'a' }, { op: 'addBar' }])).toBeUndefined()
  })
})
