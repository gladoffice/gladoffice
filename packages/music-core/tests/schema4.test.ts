// SPDX-License-Identifier: Apache-2.0
// Schema 4: import fidelity (docs/spec/music.md, Schema 4).
import { describe, expect, it } from 'vitest'
import {
  MusicFileError,
  arrange,
  newScore,
  parseMusicFile,
  serializeText,
  type ArrangedEvent,
  type Bar,
  type MusicDoc,
  type NoteEvent,
} from '../src'

const n = (pitch: number | null, base: NoteEvent['dur']['base'], extra: Partial<NoteEvent> = {}) =>
  ({ pitch, dur: { base }, ...extra }) as NoteEvent

/** C major, 4/4, 120 BPM; one section; the melody given per bar. */
function score(bars: NoteEvent[][], extra: Partial<Bar>[] = []): MusicDoc {
  const doc = newScore('T')
  doc.global.bpm = 120
  doc.tracks = doc.tracks.filter((t) => t.kind === 'notes')
  doc.sections[0]!.bars = Array.from(
    { length: Math.max(bars.length, extra.length, 1) },
    (_, i) => ({ notes: bars[i] ? { melody: bars[i]! } : {}, ...extra[i] }),
  )
  return doc
}
const melody = (doc: MusicDoc): ArrangedEvent[] =>
  arrange(doc).tracks.find((t) => t.track.id === 'melody')!.events
const rows = (events: ArrangedEvent[]) =>
  events.map((e) => [e.pitches[0], +e.start.toFixed(6), +e.dur.toFixed(6), +e.vel.toFixed(6)])

/** A score that uses every schema 4 field. */
function everything(): MusicDoc {
  const doc = score(
    [
      [
        n(60, 4, { chord: [64, 67], arp: 'up', chordVel: [0.5, 0.25], vel: 0.8 }),
        n(62, 4, { art: ['staccatissimo'] }),
        n(64, 4, { art: ['marcato', 'tenuto'] }),
        n(65, 4, { pedal: 'down', pedalAt: [{ at: 24, pedal: 'change' }] }),
        n(48, 1, { voice: 5 }),
      ],
      [n(60, 1), n(62, 4)],
    ],
    [{}, { partial: 240 }],
  )
  return doc
}

describe('music schema 4 file', () => {
  it('music file round-trips every schema 4 field', () => {
    const doc = everything()
    const text = serializeText(doc)
    const parsed = parseMusicFile(text)
    expect(parsed).toEqual(doc)
    expect(serializeText(parsed)).toBe(text)
    expect(parsed.sections[0]!.bars[0]!.notes.melody![0]).toEqual(
      n(60, 4, { chord: [64, 67], arp: 'up', chordVel: [0.5, 0.25], vel: 0.8 }),
    )
    expect(parsed.sections[0]!.bars[1]!.partial).toBe(240)
    // a 17-tuplet and 17 tempo steps in a bar
    const run = [
      n(72, 32, { tuplet: { n: 17, m: 12, unit: 32 } }),
      ...Array.from({ length: 16 }, () => n(74, 32)),
      n(60, 4),
      n(null, 4),
      n(null, 8),
    ]
    const steps = Array.from({ length: 17 }, (_, i) => ({ at: 6 + 6 * i, bpm: 100 - i }))
    const long = score([run], [{ tempoAt: steps }])
    expect(parseMusicFile(serializeText(long))).toEqual(long)
  })

  it('music parse refuses a chordVel of the wrong length and pedalAt out of order', () => {
    const refuse = (change: (events: NoteEvent[]) => void, message: RegExp) => {
      const doc = score([[n(60, 4, { dyn: 'fff' }), n(62, 4), n(64, 2)]])
      change(doc.sections[0]!.bars[0]!.notes.melody!)
      expect(() => parseMusicFile(serializeText(doc))).toThrow(MusicFileError)
      expect(() => parseMusicFile(serializeText(doc))).toThrow(message)
    }
    refuse(
      (events) => Object.assign(events[0]!, { chord: [64, 67], chordVel: [0.5] }),
      /one velocity per chord pitch/,
    )
    refuse(
      (events) =>
        (events[2]!.pedalAt = [
          { at: 24, pedal: 'down' },
          { at: 12, pedal: 'up' },
        ]),
      /pedalAt positions increase/,
    )
  })
})

describe('music schema 4 arrange', () => {
  it('music arrange rolls arpeggios, shortens staccatissimo and accents marcato', () => {
    // 120 BPM: 30 ms is 0.06 beats
    const doc = score([
      [
        n(60, 4, { chord: [64, 67], arp: 'up' }),
        n(60, 4, { chord: [64, 67], arp: 'down' }),
        n(62, 4, { art: ['staccatissimo'] }),
        n(64, 4, { art: ['marcato'] }),
      ],
      [
        n(60, 32, { chord: [62, 64, 65, 67, 69, 71], arp: 'up' }),
        n(null, 32),
        n(null, 16),
        n(null, 8),
        n(null, 2),
      ],
    ])
    expect(rows(melody(doc))).toEqual([
      [60, 0, 1, 1],
      [64, 0.06, 0.94, 1],
      [67, 0.12, 0.88, 1],
      [67, 1, 1, 1],
      [64, 1.06, 0.94, 1],
      [60, 1.12, 0.88, 1],
      [62, 2, 0.25, 1],
      [64, 3, 1, 1.5],
      // a 32nd (0.125 beats): the spread is at most half of it
      [60, 4, 0.125, 1],
      [62, 4.010417, 0.114583, 1],
      [64, 4.020833, 0.104167, 1],
      [65, 4.03125, 0.09375, 1],
      [67, 4.041667, 0.083333, 1],
      [69, 4.052083, 0.072917, 1],
      [71, 4.0625, 0.0625, 1],
    ])
  })

  it('a rolled chord whose first note is tied on leaves its short notes half their length', () => {
    const doc = score([
      [
        n(60, 32, { chord: [64, 67], arp: 'up', tie: true }),
        n(60, 32),
        n(null, 16),
        n(null, 8),
        n(null, 4),
        n(null, 2),
      ],
    ])
    expect(rows(melody(doc))).toEqual([
      [60, 0, 0.25, 1],
      [64, 0.03125, 0.09375, 1],
      [67, 0.0625, 0.0625, 1],
    ])
  })

  it('music arrange plays chord velocities and pedal marks inside an event', () => {
    const doc = score([
      [
        n(60, 4, { chord: [64, 67], chordVel: [0.5, 0.25], vel: 0.8, pedal: 'down' }),
        n(62, 2, {
          pedalAt: [
            { at: 24, pedal: 'up' },
            { at: 60, pedal: 'down' },
          ],
        }),
        n(64, 4, { pedalAt: [{ at: 24, pedal: 'up' }] }),
      ],
    ])
    expect(rows(melody(doc))).toEqual([
      // held by the pedal until it lifts half a beat into the half note
      [60, 0, 1.5, 0.8],
      [64, 0, 1.5, 0.5],
      [67, 0, 1.5, 0.25],
      // pressed again at 1 + 60/48 beats, so the half note sounds to the next lift
      [62, 1, 2.5, 1],
      [64, 3, 1, 1],
    ])
  })
})
