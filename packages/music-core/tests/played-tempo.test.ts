// SPDX-License-Identifier: Apache-2.0
// Played tempo and loudness (docs/spec/music/score-model.md, Schema 4 › Played tempo and loudness).
import { describe, expect, it } from 'vitest'
import {
  MusicFileError,
  arrange,
  newScore,
  parseMusicFile,
  secondsAt,
  serializeText,
  type Bar,
  type MusicDoc,
  type NoteEvent,
} from '../src'
import { rejected, undoable } from './helpers'

const n = (pitch: number | null, base: NoteEvent['dur']['base'], extra: Partial<NoteEvent> = {}) =>
  ({ pitch, dur: { base }, ...extra }) as NoteEvent
const four = (extra: Partial<NoteEvent>[] = []) => [60, 62, 64, 65].map((p, i) => n(p, 4, extra[i]))

/** C major, 4/4, 120 BPM; one section of the given bars of melody. */
function score(bars: NoteEvent[][], marks: Partial<Bar>[] = []): MusicDoc {
  const doc = newScore('T')
  doc.global.bpm = 120
  doc.tracks = doc.tracks.filter((t) => t.kind === 'notes')
  doc.sections[0]!.bars = Array.from({ length: Math.max(bars.length, marks.length) }, (_, i) => ({
    notes: { melody: bars[i] ?? four() },
    ...marks[i],
  }))
  return doc
}
/** Seconds at each beat, to 3 decimals: the play-time table. */
const times = (doc: MusicDoc, beats: number[]) => {
  const arrangement = arrange(doc)
  return beats.map((b) => +secondsAt(arrangement, b).toFixed(3))
}
const close = (actual: number[], expected: number[]) =>
  actual.forEach((a, i) => expect(a, `beat ${i}`).toBeCloseTo(expected[i]!, 2))

describe('music played tempo', () => {
  it('music plays a rit. over N bars as a linear tempo ramp', () => {
    // 120 → 60 over 8 beats: bpm(b) = 120 − 7.5b, seconds = 8 ln(120 / bpm(b))
    const doc = score([four(), four(), four()], [{ ramp: { bpm: 60, bars: 2 } }])
    const ramp = (b: number) => 8 * Math.log(120 / (120 - 7.5 * b))
    close(times(doc, [0, 2, 4, 6, 8, 9, 12]), [
      0,
      ramp(2),
      ramp(4),
      ramp(6),
      ramp(8),
      ramp(8) + 1,
      ramp(8) + 4,
    ])
  })

  it('music plays a ramp that starts mid-bar from its tick', () => {
    // two beats at 120, then 120 → 60 over the bar's last two beats, then 60
    const doc = score([four(), four()], [{ ramp: { bpm: 60, bars: 1, at: 96 } }])
    const ramped = 1 + 2 * Math.LN2
    close(times(doc, [1, 2, 4, 5]), [0.5, 1, ramped, ramped + 1])
    // a mid-bar tempo before the ramp sets the tempo it starts from: 60 → 120
    const from = score(
      [four(), four()],
      [{ tempoAt: [{ at: 48, bpm: 60 }], ramp: { bpm: 120, bars: 1, at: 96 } }],
    )
    close(times(from, [1, 2, 4, 5]), [0.5, 1.5, 1.5 + 2 * Math.LN2, 2 + 2 * Math.LN2])
    // a ramp starts from the tempo a running ramp plays there: 120 → 90 → 120
    const chained = score(
      [four(), four(), four()],
      [{ ramp: { bpm: 60, bars: 2 } }, { ramp: { bpm: 120, bars: 1 } }],
    )
    const half = 8 * Math.log(120 / 90)
    close(times(chained, [4, 8, 9]), [half, 2 * half, 2 * half + 0.5])
  })

  it('music plays a ramp only on the bars that follow it in play order', () => {
    // 1 |: 2 | [1. 3 (rit. from beat 2) :| [2. 4 | 5: the second ending is not slowed
    const doc = score(
      [four(), four(), four(), four(), four()],
      [
        {},
        { repeatStart: true },
        { ending: [1], repeatEnd: 2, ramp: { bpm: 60, bars: 1, at: 48 } },
        { ending: [2] },
        {},
      ],
    )
    // play order 1 2 3 2 4 5: beats 16–20 are bar 4, at 120 again
    const [start, end] = times(doc, [16, 20])
    expect(end! - start!).toBeCloseTo(2, 6)
    // a ramp's target still holds on the bars after it in play order
    const held = score([four(), four()], [{ ramp: { bpm: 60, bars: 1 } }])
    const [b4, b8] = times(held, [4, 8])
    expect(b8! - b4!).toBeCloseTo(4, 6)
  })

  it('after a jump past two endings the tempo is that of the ending played last', () => {
    // 1 (segno) |[1. 2 (rit.) :| [2. 3 | 4 | [1. 5 :| [2. 6 | D.S. al coda 7
    const doc = score(
      [four(), four(), four(), four(), four(), four()],
      [
        { repeatStart: true },
        { ending: [1], repeatEnd: 2, tempo: 60 },
        { ending: [2] },
        { repeatStart: true },
        { ending: [1], repeatEnd: 2 },
        { ending: [2] },
      ],
    )
    // play order 1 2 1 3 4 5 4 6: every bar but the first ending is at 120
    const [a, b, c, d] = times(doc, [12, 16, 20, 28])
    expect([b! - a!, c! - b!, d! - c!].map((s) => +s.toFixed(6))).toEqual([2, 2, 4])
    // an outer repeat's endings right after an inner one's are endings of their own
    const nested = score(
      [four(), four(), four(), four(), four()],
      [
        { repeatStart: true },
        { ending: [1, 2], repeatEnd: 3 },
        { ending: [3], tempo: 60 },
        { ending: [1], repeatEnd: 2 },
        { ending: [2] },
      ],
    )
    const last = arrange(nested).tracks[0]!.events.slice(-2)
    expect(last[1]!.start - last[0]!.start).toBeCloseTo(1, 6)
  })

  it('music plays a mid-bar tempo change at its tick', () => {
    const doc = score([four(), four()], [{ tempoAt: [{ at: 96, bpm: 60 }] }])
    expect(times(doc, [1, 2, 3, 4, 5])).toEqual([0.5, 1, 2, 3, 4])
  })

  it('music plays a sound-only dynamic at its level', () => {
    const doc = score([
      four([{ dyn: 'f' }, { soundLevel: 0.4 }, {}, { hairpin: 'cresc' }]),
      four([{ soundLevel: 0.7 }, { dyn: 'p', soundLevel: 1 }, {}, {}]),
    ])
    const vel = arrange(doc).tracks[0]!.events.map((e) => +e.vel.toFixed(3))
    // the hairpin from 0.4 ends at the next level, 0.7; an event with a dyn ignores it
    expect(vel).toEqual([0.85, 0.4, 0.4, 0.4, 0.7, 0.4, 0.4, 0.4])
  })
})

describe('music played tempo file and ops', () => {
  it('music file round-trips ramp at and soundLevel', () => {
    const doc = score(
      [four([{}, { soundLevel: 0.55 }]), four()],
      [{ ramp: { bpm: 60, bars: 2, at: 96 } }],
    )
    const text = serializeText(doc)
    expect(text).toContain('ramp=60:2:96')
    expect(text).toContain('soundLevel=0.55')
    const parsed = parseMusicFile(text)
    expect(parsed).toEqual(doc)
    expect(serializeText(parsed)).toBe(text)
  })

  it('music refuses a ramp at outside its bar', () => {
    for (const at of [192, 0, 1.5]) {
      const text = serializeText(score([four()], [{ ramp: { bpm: 60, bars: 1, at } }]))
      expect(() => parseMusicFile(text), String(at)).toThrow(MusicFileError)
    }
    const loud = serializeText(score([four([{ soundLevel: 2 }])]))
    expect(() => parseMusicFile(loud)).toThrow(MusicFileError)
  })

  it('music ops setBar and setExpression set ramp at and soundLevel', () => {
    const doc = undoable(score([four(), four()]), [
      { op: 'setBar', section: 'a', bar: 2, ramp: { bpm: 60, bars: 1, at: 96 } },
      { op: 'setExpression', section: 'a', bar: 1, note: 1, soundLevel: 0.25 },
    ])
    expect(doc.sections[0]!.bars[1]!.ramp).toEqual({ bpm: 60, bars: 1, at: 96 })
    expect(doc.sections[0]!.bars[0]!.notes.melody![0]!.soundLevel).toBe(0.25)
    const cleared = undoable(doc, [
      { op: 'setExpression', section: 'a', bar: 1, note: 1, soundLevel: null },
    ])
    expect(cleared.sections[0]!.bars[0]!.notes.melody![0]!.soundLevel).toBeUndefined()
    expect(
      rejected(newScore(), [
        { op: 'setBar', section: 'a', bar: 2, ramp: { bpm: 60, bars: 1, at: 192 } },
      ]).error,
    ).toContain("A bar 2: a ramp on beat 5 lies past the bar's end (4 beats)")
    expect(
      rejected(
        undoable(newScore(), [
          { op: 'setBar', section: 'a', bar: 2, ramp: { bpm: 60, bars: 1, at: 144 } },
        ]),
        [{ op: 'setBar', section: 'a', bar: 2, timeSig: [2, 4] }],
      ).error,
    ).toContain('past the bar')
  })
})
