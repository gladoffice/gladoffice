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
  it('music file writes schema 4 only for a schema 4 field and round-trips every one', () => {
    const plain = score([[n(60, 4, { art: ['accent'] }), n(62, 4), n(64, 2)]])
    expect(serializeText(plain)).toContain('"schema": 2')
    for (const event of [
      n(60, 4, { art: ['staccatissimo'] }),
      n(60, 4, { art: ['marcato'] }),
      n(60, 4, { chord: [64], arp: 'down' }),
      n(60, 4, { chord: [64], chordVel: [0.5] }),
      n(60, 4, { pedalAt: [{ at: 12, pedal: 'up' }] }),
    ])
      expect(serializeText(score([[event, n(62, 4), n(64, 2)]]))).toContain('"schema": 4')
    expect(serializeText(score([[n(60, 1), n(48, 1, { voice: 5 })]])), 'a fifth voice').toContain(
      '"schema": 4',
    )
    const run = (count: number) => [
      n(72, 32, { tuplet: { n: count, m: 12, unit: 32 } }),
      ...Array.from({ length: count - 1 }, () => n(74, 32)),
      n(60, 4),
      n(null, 4),
      n(null, 8),
    ]
    expect(serializeText(score([run(15)]))).toContain('"schema": 2')
    expect(serializeText(score([run(17)]))).toContain('"schema": 4')
    const steps = Array.from({ length: 17 }, (_, i) => ({ at: 6 + 6 * i, bpm: 100 - i }))
    expect(serializeText(score([[n(60, 1)]], [{ tempoAt: steps.slice(0, 16) }]))).toContain(
      '"schema": 3',
    )
    expect(serializeText(score([[n(60, 1)]], [{ tempoAt: steps }]))).toContain('"schema": 4')
    expect(serializeText(score([[n(60, 1)], [n(60, 1)]], [{}, { partial: 96 }]))).toContain(
      '"schema": 2',
    )
    const doc = everything()
    const text = serializeText(doc)
    expect(text).toContain('"schema": 4')
    const parsed = parseMusicFile(text)
    expect(serializeText(parsed)).toBe(text)
    expect(parsed.sections[0]!.bars[0]!.notes.melody![0]).toEqual(
      n(60, 4, { chord: [64, 67], arp: 'up', chordVel: [0.5, 0.25], vel: 0.8 }),
    )
    expect(parsed.sections[0]!.bars[1]!.partial).toBe(240)
  })

  it('music parse refuses a schema 4 field in a schema 3 file and a chordVel of the wrong length', () => {
    const base = () =>
      JSON.parse(serializeText(score([[n(60, 4, { dyn: 'fff' }), n(62, 4), n(64, 2)]])))
    const refuse = (
      change: (doc: { sections: { bars: Bar[] }[]; schema: number }) => void,
      message: RegExp,
    ) => {
      const doc = base()
      expect(doc.schema).toBe(3)
      change(doc)
      expect(() => parseMusicFile(JSON.stringify(doc))).toThrow(MusicFileError)
      expect(() => parseMusicFile(JSON.stringify(doc))).toThrow(message)
      doc.schema = 4
      return doc
    }
    const melody = (doc: { sections: { bars: Bar[] }[] }) => doc.sections[0]!.bars[0]!.notes.melody!
    let doc = refuse((d) => (melody(d)[1]!.art = ['marcato']), /melody\[1\]\.art: needs schema 4/)
    expect(() => parseMusicFile(JSON.stringify(doc))).not.toThrow()
    doc = refuse((d) => (melody(d)[1]!.arp = 'up'), /melody\[1\]\.arp/)
    doc = refuse((d) => melody(d).push(n(48, 1, { voice: 6 })), /melody\[3\]\.voice/)
    expect(() => parseMusicFile(JSON.stringify(doc))).not.toThrow()
    doc = refuse((d) => (d.sections[0]!.bars[0]!.partial = 240), /bars\[0\]\.partial/)
    expect(() => parseMusicFile(JSON.stringify(doc))).not.toThrow()
    doc = refuse(
      (d) => Object.assign(melody(d)[0]!, { chord: [64, 67], chordVel: [0.5] }),
      /chordVel/,
    )
    expect(() => parseMusicFile(JSON.stringify(doc))).toThrow(/one velocity per chord pitch/)
    doc = refuse(
      (d) =>
        (melody(d)[2]!.pedalAt = [
          { at: 24, pedal: 'down' },
          { at: 12, pedal: 'up' },
        ]),
      /pedalAt/,
    )
    expect(() => parseMusicFile(JSON.stringify(doc))).toThrow(/pedalAt positions increase/)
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
