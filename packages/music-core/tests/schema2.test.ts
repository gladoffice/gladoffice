// SPDX-License-Identifier: Apache-2.0
// Schema 2: classical notation (docs/spec/music.md, Schema 2).
import { describe, expect, it } from 'vitest'
import {
  applyMusicOps,
  arrange,
  beatAt,
  checkScore,
  exportMidi,
  exportMusicXml,
  importMidi,
  importMusicXml,
  newScore,
  parseMusicFile,
  playOrder,
  secondsAt,
  sectionContexts,
  serializeText,
  voiceEvents,
  voiceTicks,
  type Bar,
  type MusicDoc,
  type NoteEvent,
} from '../src'
import { segmentSpecs } from '../src/synth/render'
import { undoable } from './helpers'

const n = (pitch: number | null, base: NoteEvent['dur']['base'], extra: Partial<NoteEvent> = {}) =>
  ({ pitch, dur: { base }, ...extra }) as NoteEvent

/** C major, 4/4, 120 BPM; one section "a" of four bars; the melody given per bar. */
function score(bars: NoteEvent[][], extra: Partial<Bar>[] = []): MusicDoc {
  const doc = newScore('T')
  doc.global.bpm = 120
  // only the melody plays, so tests read one track
  doc.tracks = doc.tracks.filter((t) => t.kind === 'notes')
  doc.sections[0]!.bars = Array.from(
    { length: Math.max(bars.length, extra.length, 1) },
    (_, i) => ({
      notes: bars[i] ? { melody: bars[i]! } : {},
      ...extra[i],
    }),
  )
  return doc
}
const ok = (doc: MusicDoc, ops: unknown[]): MusicDoc => {
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) throw new Error(JSON.stringify(result.failure))
  return result.doc
}
const fail = (doc: MusicDoc, ops: unknown[]) => {
  const result = applyMusicOps(doc, ops)
  if (!('failure' in result)) throw new Error('expected a failure')
  return result.failure
}
const melody = (doc: MusicDoc) => arrange(doc).tracks.find((t) => t.track.id === 'melody')!.events
const bar = (doc: MusicDoc, b: number) => doc.sections[0]!.bars[b - 1]!.notes.melody!
const four = () => [n(60, 4), n(62, 4), n(64, 4), n(65, 4)]
/** every voice of every bar holds exactly its bar */
const full = (doc: MusicDoc) => {
  for (const section of doc.sections) {
    const contexts = sectionContexts(doc, section)
    section.bars.forEach((b, i) => {
      for (const events of Object.values(b.notes)) {
        expect(voiceTicks(voiceEvents(events, 1))).toBe(contexts[i]!.ticks)
        const two = voiceEvents(events, 2)
        if (two.length) expect(voiceTicks(two)).toBe(contexts[i]!.ticks)
      }
    })
  }
}
/** (tick, key) of every note-on in a format-1 MIDI file with 480 ticks a beat */
function noteOns(bytes: Uint8Array): [number, number][] {
  expect((bytes[12]! << 8) | bytes[13]!).toBe(480)
  const out: [number, number][] = []
  let at = 14
  while (at < bytes.length) {
    const end =
      at +
      8 +
      ((bytes[at + 4]! << 24) | (bytes[at + 5]! << 16) | (bytes[at + 6]! << 8) | bytes[at + 7]!)
    let i = at + 8
    let tick = 0
    let status = 0
    while (i < end) {
      let delta = 0
      do delta = (delta << 7) | (bytes[i]! & 127)
      while (bytes[i++]! & 128)
      tick += delta
      if (bytes[i]! & 128) status = bytes[i++]!
      if (status === 0xff) {
        i++
        let length = 0
        do length = (length << 7) | (bytes[i]! & 127)
        while (bytes[i++]! & 128)
        i += length
      } else if (status >> 4 === 0xc || status >> 4 === 0xd) i += 1
      else {
        if (status >> 4 === 0x9 && bytes[i + 1]! > 0) out.push([tick, bytes[i]!])
        i += 2
      }
    }
    at = end
  }
  return out
}
const close = (values: number[], expected: number[]) =>
  values.forEach((v, i) => expect(v).toBeCloseTo(expected[i]!, 6))

/** A score that uses every schema 2 feature. */
function everything(): MusicDoc {
  return score(
    [
      [
        n(60, 8, { tuplet: { n: 3, m: 2, unit: 8 }, dyn: 'p', hairpin: 'cresc', pedal: 'down' }),
        n(62, 8),
        n(64, 8),
        n(67, 16, { grace: 'acciaccatura' }),
        n(65, 4, { art: ['staccato', 'accent'] }),
        n(67, 32),
        { pitch: 67, dur: { base: 16, dots: 1 } },
        { pitch: 69, dur: { base: 8, dots: 2 } },
        n(71, 16, { hairpin: 'end', dyn: 'f', pedal: 'up' }),
        { pitch: 72, dur: { base: 16, dots: 1 } },
        n(52, 1, { voice: 2 }),
      ],
      [{ pitch: 72, dur: { base: 2, dots: 1 }, art: ['fermata'] }],
    ],
    [
      { repeatStart: true, tempo: 96, ramp: { bpm: 80, bars: 2 } },
      { key: 'A minor', timeSig: [3, 4], ending: [1], repeatEnd: 2 },
    ],
  )
}

describe('music schema 2 file', () => {
  it('music parse rejects a tuplet group that does not close', () => {
    const bad = (events: NoteEvent[], message: RegExp) => {
      expect(() => parseMusicFile(serializeText(score([events])))).toThrow(message)
    }
    const t = { n: 3, m: 2, unit: 8 } as const
    // runs past n × unit
    bad([n(60, 8, { tuplet: t }), n(62, 8), n(64, 4), n(65, 4), n(67, 4)], /does not close/)
    // ends with the bar
    bad([n(60, 4), n(62, 4), n(64, 4), n(65, 8, { tuplet: t }), n(67, 8)], /does not close/)
    // nested
    bad(
      [n(60, 8, { tuplet: t }), n(62, 8, { tuplet: t }), n(64, 8), n(65, 4), n(67, 2)],
      /do not nest/,
    )
    bad([n(null, 8, { grace: 'acciaccatura' }), ...four()], /grace note is not a rest/)
    bad([{ pitch: 60, dur: { base: 32, dots: 2 } }, ...four()], /two dots/)
  })

  it('music parse takes tuplets of n 2 to 64 in the time of m 1 to 64, n and m apart', () => {
    // a group of n 64ths in the time of m, then rests to the 4/4 bar's end
    const group = (tn: number, tm: number): NoteEvent[] => [
      n(60, 64, { tuplet: { n: tn, m: tm, unit: 64 } }),
      ...Array.from({ length: tn - 1 }, () => n(62, 64)),
      ...Array.from({ length: 64 - tm }, () => n(null, 64)),
    ]
    const parses = (tn: number, tm: number) => {
      const doc = score([group(tn, tm)])
      return () => parseMusicFile(serializeText(doc))
    }
    for (const [tn, tm] of [
      [64, 16],
      [63, 64],
      [2, 1],
      [64, 63],
    ] as const)
      expect(parses(tn, tm)).not.toThrow()
    for (const [tn, tm] of [
      [65, 16],
      [3, 65],
      [1, 2],
      [16, 16],
    ] as const)
      expect(parses(tn, tm)).toThrow(/tuplet\.[nm]\b.*(?:64|2)|n and m must differ/)
  })

  it('music file round-trips every schema 2 feature', () => {
    const doc = everything()
    doc.meta.source = 'https://example.org/score.mxl'
    doc.meta.license = 'CC0-1.0'
    doc.meta.transcription = {
      edition: 'OpenScore',
      deviations: [{ kind: 'dropped', part: 'Piano', measure: 3, what: 'trill' }],
    }
    const text = serializeText(doc)
    const parsed = parseMusicFile(text)
    expect(serializeText(parsed)).toBe(text)
    expect(parsed.sections[0]!.bars[1]!.timeSig).toEqual([3, 4])
    // voice 1 is written first
    expect(parsed.sections[0]!.bars[0]!.notes.melody!.at(-1)!.voice).toBe(2)
  })
})

describe('music schema 2 ops', () => {
  it('music ops keep every voice of every bar exactly full', () => {
    let doc = score([four(), four()])
    doc = ok(doc, [
      { op: 'setNote', section: 'a', bar: 1, note: 1, voice: 2, pitch: 48, dur: '2' },
      { op: 'insertNote', section: 'a', bar: 1, note: 2, voice: 2, pitch: 50, dur: '8.' },
      { op: 'setNote', section: 'a', bar: 1, note: 1, dur: '32' },
      { op: 'setNote', section: 'a', bar: 2, note: 2, dur: '4..' },
      { op: 'transpose', section: 'a', bar: 1, voice: 2, semitones: 12 },
    ])
    full(doc)
    const two = voiceEvents(bar(doc, 1), 2)
    expect(two.map((e) => e.pitch)).toEqual([60, 62, null, null])
    expect(voiceEvents(bar(doc, 1), 1)[0]).toMatchObject({ pitch: 60, dur: { base: 32 } })
    expect(checkScore(doc).filter((i) => i.code.startsWith('bar-'))).toEqual([])
    const voiceOne = voiceEvents(bar(doc, 1), 1)
    doc = undoable(doc, [{ op: 'deleteVoice', section: 'a', bar: 1 }])
    expect(bar(doc, 1).some((e) => e.voice === 2)).toBe(false)
    // voice 1 is left as it was, and the bar still holds exactly its time
    expect(bar(doc, 1)).toEqual(voiceOne)
    full(doc)
  })

  it('music ops make and remove a triplet', () => {
    let doc = ok(score([four()]), [{ op: 'addTuplet', section: 'a', bar: 1, note: 2 }])
    expect(bar(doc, 1).slice(1, 4)).toEqual([
      { pitch: 62, dur: { base: 8 }, tuplet: { n: 3, m: 2, unit: 8 } },
      { pitch: null, dur: { base: 8 } },
      { pitch: null, dur: { base: 8 } },
    ])
    full(doc)
    // a half into a quintuplet of eighths: 5 in the time of 4
    doc = ok(doc, [
      { op: 'setNote', section: 'a', bar: 1, note: 5, dur: '2' },
      { op: 'addTuplet', section: 'a', bar: 1, note: 5, n: 5 },
    ])
    expect(bar(doc, 1)[4]!.tuplet).toEqual({ n: 5, m: 4, unit: 8 })
    full(doc)
    expect(fail(doc, [{ op: 'addTuplet', section: 'a', bar: 1, note: 3 }]).error).toMatch(
      /in a tuplet already/,
    )
    doc = ok(doc, [{ op: 'removeTuplet', section: 'a', bar: 1, note: 3 }])
    expect(bar(doc, 1).slice(0, 3)).toEqual([
      { pitch: 60, dur: { base: 4 } },
      { pitch: 62, dur: { base: 4 } },
      { pitch: 64, dur: { base: 8 }, tuplet: { n: 5, m: 4, unit: 8 } },
    ])
    full(doc)
    // a duplet: a dotted quarter as two eighths in the time of three
    const duplet = ok(score([[{ pitch: 60, dur: { base: 4, dots: 1 } }, n(62, 8), n(64, 2)]]), [
      { op: 'addTuplet', section: 'a', bar: 1, note: 1, n: 2 },
    ])
    expect(bar(duplet, 1)[0]!.tuplet).toEqual({ n: 2, m: 3, unit: 8 })
    full(duplet)
  })

  it('a triplet survives the saved file, the MusicXML export and the MIDI export', async () => {
    const doc = undoable(score([four()]), [
      { op: 'addTuplet', section: 'a', bar: 1, note: 2 },
      { op: 'setNote', section: 'a', bar: 1, note: 3, pitch: 64 },
      { op: 'setNote', section: 'a', bar: 1, note: 4, pitch: 65 },
    ])
    const triplet = { n: 3, m: 2, unit: 8 } as const
    const written = [
      n(60, 4),
      n(62, 8, { tuplet: triplet }),
      n(64, 8),
      n(65, 8),
      n(64, 4),
      n(65, 4),
    ]
    expect(bar(doc, 1)).toEqual(written)
    expect(bar(parseMusicFile(serializeText(doc)), 1)).toEqual(written)
    // MusicXML: three eighths with a 3:2 time modification, the bracket from D to F
    const xml = exportMusicXml(doc).text
    const notes = xml.match(/<note>[\s\S]*?<\/note>/g)!.slice(0, 4)
    const modification =
      '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes><normal-type>eighth</normal-type></time-modification>'
    expect(notes.map((x) => x.includes(modification))).toEqual([false, true, true, true])
    expect(notes[1]).toContain('<tuplet type="start"/>')
    expect(notes[3]).toContain('<tuplet type="stop"/>')
    expect(Object.values((await importMusicXml(xml)).doc.sections[0]!.bars[0]!.notes)[0]).toEqual(
      written,
    )
    // MIDI: each triplet eighth is a third of a beat (160 of 480 ticks), on the beat grid
    const midi = exportMidi(doc).bytes
    expect(noteOns(midi)).toEqual([
      [0, 60],
      [480, 62],
      [640, 64],
      [800, 65],
      [960, 64],
      [1440, 65],
    ])
    const back = Object.values(importMidi(midi).doc.sections[0]!.bars[0]!.notes)[0]!
    expect(back.map(({ vel: _, ...e }) => e)).toEqual(written)
  })

  it('music ops change a duration inside a tuplet within the group', () => {
    let doc = ok(score([four()]), [{ op: 'addTuplet', section: 'a', bar: 1, note: 1 }])
    doc = ok(doc, [{ op: 'setNote', section: 'a', bar: 1, note: 1, dur: '4' }])
    expect(
      bar(doc, 1)
        .slice(0, 3)
        .map((e) => [e.pitch, e.dur.base, !!e.tuplet]),
    ).toEqual([
      [60, 4, true],
      [null, 8, false],
      [62, 4, false],
    ])
    full(doc)
    expect(fail(doc, [{ op: 'setNote', section: 'a', bar: 1, note: 1, dur: '2' }]).error).toMatch(
      /crosses/,
    )
    // an insert inside the group is cut at the group's end
    doc = ok(doc, [{ op: 'insertNote', section: 'a', bar: 1, note: 2, pitch: 61, dur: '16' }])
    expect(
      bar(doc, 1)
        .slice(0, 4)
        .map((e) => [e.pitch, e.dur.base]),
    ).toEqual([
      [60, 4],
      [61, 16],
      [null, 16],
      [62, 4],
    ])
    full(doc)
  })

  it('music ops insert and delete a grace note without bar time', () => {
    let doc = ok(score([four()]), [
      { op: 'insertGrace', section: 'a', bar: 1, note: 2, pitch: 'D5', kind: 'appoggiatura' },
    ])
    expect(bar(doc, 1)[1]).toEqual({ pitch: 74, dur: { base: 8 }, grace: 'appoggiatura' })
    expect(bar(doc, 1)).toHaveLength(5)
    full(doc)
    // a duration change on it does not move the bar
    doc = ok(doc, [{ op: 'setNote', section: 'a', bar: 1, note: 2, dur: '16' }])
    full(doc)
    expect(
      fail(doc, [{ op: 'setNote', section: 'a', bar: 1, note: 2, pitch: null }]).error,
    ).toMatch(/not a rest/)
    doc = ok(doc, [{ op: 'deleteNote', section: 'a', bar: 1, note: 2 }])
    expect(bar(doc, 1)).toEqual(four())
  })

  it('music ops setBar changes the time signature and re-fills the bars it governs', () => {
    let doc = score(
      [four(), four(), four(), four()],
      [{}, {}, { chords: [{ beat: 4, symbol: 'G' }] }],
    )
    doc = ok(doc, [{ op: 'setBar', section: 'a', bar: 3, timeSig: [3, 4], tempo: 80 }])
    expect(bar(doc, 3).map((e) => e.pitch)).toEqual([60, 62, 64])
    expect(bar(doc, 4).map((e) => e.pitch)).toEqual([60, 62, 64])
    expect(doc.sections[0]!.bars[2]!.chords).toBeUndefined()
    full(doc)
    // the global signature now governs bars 1 and 2 only
    doc = ok(doc, [{ op: 'setGlobal', timeSig: [2, 4] }])
    expect(bar(doc, 1)).toHaveLength(2)
    expect(bar(doc, 3)).toHaveLength(3)
    full(doc)
    doc = ok(doc, [
      { op: 'setBar', section: 'a', bar: 1, repeatStart: true, key: 'e minor' },
      { op: 'setBar', section: 'a', bar: 2, repeatEnd: 2, ending: [1] },
      {
        op: 'setBar',
        section: 'a',
        bar: 3,
        timeSig: null,
        tempo: null,
        ramp: { bpm: 60, bars: 2 },
      },
    ])
    const bars = doc.sections[0]!.bars
    expect(bars[0]).toMatchObject({ repeatStart: true, key: 'E minor' })
    expect(bars[1]).toMatchObject({ repeatEnd: 2, ending: [1] })
    expect(bars[2]!.timeSig).toBeUndefined()
    expect(bars[2]!.ramp).toEqual({ bpm: 60, bars: 2 })
    full(doc)
    expect(fail(doc, [{ op: 'setBar', section: 'a', bar: 1, key: 'H major' }]).error).toMatch(
      /unknown key/,
    )
  })

  it('music ops setExpression sets and clears marks', () => {
    let doc = ok(score([four()]), [
      {
        op: 'setExpression',
        section: 'a',
        bar: 1,
        note: 1,
        dyn: 'pp',
        hairpin: 'cresc',
        pedal: 'down',
        art: ['tenuto', 'staccato'],
      },
    ])
    expect(bar(doc, 1)[0]).toEqual({
      pitch: 60,
      dur: { base: 4 },
      art: ['staccato', 'tenuto'],
      dyn: 'pp',
      hairpin: 'cresc',
      pedal: 'down',
    })
    doc = ok(doc, [
      { op: 'setExpression', section: 'a', bar: 1, note: 1, dyn: null, pedal: null, art: [] },
    ])
    expect(bar(doc, 1)[0]).toEqual({ pitch: 60, dur: { base: 4 }, hairpin: 'cresc' })
  })
})

describe('music schema 2 check', () => {
  it('music check reports a voice that is not full, a dangling grace note and an open hairpin', () => {
    const doc = score([
      [...four(), n(48, 2, { voice: 2 })],
      [
        n(60, 4, { hairpin: 'dim' }),
        n(62, 4),
        n(64, 4),
        n(66, 8, { grace: 'appoggiatura' }),
        n(null, 4),
        n(67, 8, { grace: 'acciaccatura' }),
      ],
      // after-graces: they end the note before them, so they do not dangle
      [n(60, 1), n(59, 16, { grace: 'appoggiatura' }), n(60, 16, { grace: 'appoggiatura' })],
    ])
    const issues = checkScore(doc)
    expect(issues.find((i) => i.code === 'bar-underfull')).toMatchObject({ bar: 1, voice: 2 })
    expect(issues.filter((i) => i.code === 'grace-dangling')).toMatchObject([{ bar: 2, note: 6 }])
    expect(issues.find((i) => i.code === 'hairpin-open')).toMatchObject({ bar: 2, note: 1 })
    expect(checkScore(everything()).filter((i) => i.severity === 'error')).toEqual([])
  })
})

describe('music schema 2 arrange', () => {
  it('music arrange plays a triplet in the time of two', () => {
    const t = { n: 3, m: 2, unit: 8 } as const
    const doc = score([[n(60, 8, { tuplet: t }), n(62, 8), n(64, 8), n(65, 4), n(67, 2)]])
    const events = melody(doc)
    close(
      events.map((e) => e.start),
      [0, 1 / 3, 2 / 3, 1, 2],
    )
    close(
      events.map((e) => e.dur),
      [1 / 3, 1 / 3, 1 / 3, 1, 2],
    )
  })

  it('music arrange expands repeats and voltas', () => {
    const bars = (extra: Partial<Bar>[]) => extra.map((e) => ({ notes: {}, ...e }) as Bar)
    const order = (extra: Partial<Bar>[]) => playOrder(bars(extra)).map((p) => p.index + 1)
    // |: 1 2 [3 e1 :|] [4 e2]
    expect(
      order([{ repeatStart: true }, {}, { ending: [1], repeatEnd: 2 }, { ending: [2] }]),
    ).toEqual([1, 2, 3, 1, 2, 4])
    // a repeat end with no start goes back to the first bar; three times
    expect(order([{}, { repeatEnd: 3 }, {}])).toEqual([1, 2, 1, 2, 1, 2, 3])
    // two repeats in a row, the second from after the first
    expect(order([{ repeatEnd: 2 }, {}, { repeatEnd: 2 }])).toEqual([1, 1, 2, 3, 2, 3])
    // after a volta the next repeat starts its own passes
    expect(
      order([
        { repeatStart: true },
        { ending: [1], repeatEnd: 2 },
        { ending: [2] },
        { repeatStart: true },
        { ending: [1], repeatEnd: 2 },
        { ending: [2] },
      ]),
    ).toEqual([1, 2, 1, 3, 4, 5, 4, 6])
    const doc = score([four(), four(), four()], [{ repeatStart: true }, { repeatEnd: 2 }])
    const arrangement = arrange(doc)
    expect(arrangement.bars.map((b) => [b.bar, b.repeatPass])).toEqual([
      [1, 1],
      [2, 1],
      [1, 2],
      [2, 2],
      [3, 1],
    ])
    expect(arrangement.totalBeats).toBe(20)
    expect(melody(doc)).toHaveLength(20)
  })

  it('music arrange unfolds nested repeats', () => {
    const order = (extra: Partial<Bar>[]) =>
      playOrder(extra.map((e) => ({ notes: {}, ...e }) as Bar)).map((p) => p.index + 1)
    const S = { repeatStart: true } as const
    // |: 1 |: 2 :| 3 :|
    expect(order([S, { ...S, repeatEnd: 2 }, { repeatEnd: 2 }])).toEqual([1, 2, 2, 3, 1, 2, 2, 3])
    // the inner repeat three times on each of the outer's two passes, then 4
    expect(order([S, { ...S, repeatEnd: 3 }, { repeatEnd: 2 }, {}])).toEqual([
      1, 2, 2, 2, 3, 1, 2, 2, 2, 3, 4,
    ])
    // |: 1 |: 2 [3 e1 :|] [4 e2] 5 :| 6: the voltas bind to the inner repeat
    const voltas = [S, S, { ending: [1], repeatEnd: 2 }, { ending: [2] }, { repeatEnd: 2 }, {}]
    expect(order(voltas)).toEqual([1, 2, 3, 2, 4, 5, 1, 2, 3, 2, 4, 5, 6])
    expect(playOrder(voltas.map((e) => ({ notes: {}, ...e }) as Bar)).map((p) => p.pass)).toEqual([
      1, 1, 1, 2, 2, 1, 2, 1, 1, 2, 2, 2, 1,
    ])
    // |: 1 |: 2 :| [3 e1 :|] [4 e2]: after the inner repeat, the volta is the outer one's
    expect(
      order([S, { ...S, repeatEnd: 2 }, { ending: [1], repeatEnd: 2 }, { ending: [2] }]),
    ).toEqual([1, 2, 2, 3, 1, 2, 2, 4])
    // |: 1 |: 2 [3 e1 :|] [4 e2] [5 e1 :|] [6 e2]: two volta groups back to back
    expect(
      order([
        S,
        S,
        { ending: [1], repeatEnd: 2 },
        { ending: [2] },
        { ending: [1], repeatEnd: 2 },
        { ending: [2] },
      ]),
    ).toEqual([1, 2, 3, 2, 4, 5, 1, 2, 3, 2, 4, 6])
    // |: 1 [2 e1 :|] [3 e2] 4 [5 e1 :|] [6 e2]: the second repeat, with no start, goes
    // back to the bar after the first one's voltas; the pass is 1 again after them
    const second = [
      S,
      { ending: [1], repeatEnd: 2 },
      { ending: [2] },
      {},
      { ending: [1], repeatEnd: 2 },
      { ending: [2] },
    ]
    expect(playOrder(second.map((e) => ({ notes: {}, ...e }) as Bar))).toEqual(
      [
        [1, 1],
        [2, 1],
        [1, 2],
        [3, 2],
        [4, 1],
        [5, 1],
        [4, 2],
        [6, 2],
      ].map(([bar, pass]) => ({ index: bar! - 1, pass })),
    )
    // |: 1 |: 2 [3 e1 :|] [4 e2] 5 :| D.C.: after the jump no repeat is taken, inner or outer
    expect(
      order([S, S, { ending: [1], repeatEnd: 2 }, { ending: [2] }, { repeatEnd: 2, jump: 'dc' }]),
    ).toEqual([1, 2, 3, 2, 4, 5, 1, 2, 3, 2, 4, 5, 1, 2, 4, 5])
    // |: 1 |: 2 :| 3 :| 4 D.C.
    expect(order([S, { ...S, repeatEnd: 2 }, { repeatEnd: 2 }, { jump: 'dc' }])).toEqual([
      1, 2, 2, 3, 1, 2, 2, 3, 4, 1, 2, 3, 4,
    ])
    // |: 1 |: 2 :| 3 [Fine] :| 4 D.C. al Fine
    expect(
      order([S, { ...S, repeatEnd: 2 }, { repeatEnd: 2, fine: true }, { jump: 'dc' }]),
    ).toEqual([1, 2, 2, 3, 1, 2, 2, 3, 4, 1, 2, 3])
    // 1 |: 2 [segno] |: 3 :| 4 [to coda] :| 5 D.S. al Coda, 6 [coda]
    expect(
      order([
        {},
        { ...S, segno: true },
        { ...S, repeatEnd: 2 },
        { repeatEnd: 2, toCoda: true },
        { jump: 'ds' },
        { coda: true },
      ]),
    ).toEqual([1, 2, 3, 3, 4, 2, 3, 3, 4, 5, 2, 3, 4, 6])
  })

  it('after D.C. each volta group plays its own last ending', () => {
    // |: 1 [2 e1 :|] [3 e2, Fine] |: 4 [5 e1 e2 :|] [6 e3] 7 D.C. al Fine
    const bars = [
      { repeatStart: true },
      { ending: [1], repeatEnd: 2 },
      { ending: [2], fine: true },
      { repeatStart: true },
      { ending: [1, 2], repeatEnd: 3 },
      { ending: [3] },
      { jump: 'dc' },
    ].map((bar) => ({ notes: {}, ...bar }) as Bar)
    expect(playOrder(bars).map((p) => p.index + 1)).toEqual([1, 2, 1, 3, 4, 5, 4, 5, 4, 6, 7, 1, 3])
  })

  it('music arrange gives a volta group with more than one repeat end to its own repeat', () => {
    const order = (extra: Partial<Bar>[]) =>
      playOrder(extra.map((e) => ({ notes: {}, ...e }) as Bar)).map((p) => p.index + 1)
    const S = { repeatStart: true } as const
    // |: 1 [2 e1 :|] [3 e2 :|] [4 e3] 5: three endings, the repeat plays three times
    expect(
      order([S, { ending: [1], repeatEnd: 3 }, { ending: [2], repeatEnd: 3 }, { ending: [3] }, {}]),
    ).toEqual([1, 2, 1, 3, 1, 4, 5])
    expect(
      order([S, { ending: [1], repeatEnd: 2 }, { ending: [2], repeatEnd: 3 }, { ending: [3] }, {}]),
    ).toEqual([1, 2, 1, 3, 1, 4, 5])
    // a stray :| on the last volta ends the repeat
    expect(order([S, { ending: [1], repeatEnd: 2 }, { ending: [2], repeatEnd: 2 }, {}])).toEqual([
      1, 2, 1, 3, 4,
    ])
    // |: 1 [2 e1 :|] [3 e2 |: ] 4 :|: the last volta starts the next repeat and plays first
    expect(
      order([S, { ending: [1], repeatEnd: 2 }, { ...S, ending: [2] }, { repeatEnd: 2 }]),
    ).toEqual([1, 2, 1, 3, 4, 3, 4])
    // its ending is not a volta of the repeat it opens: that repeat's third pass plays it too
    expect(
      order([S, { ending: [1], repeatEnd: 2 }, { ...S, ending: [2] }, { repeatEnd: 3 }]),
    ).toEqual([1, 2, 1, 3, 4, 3, 4, 3, 4])
    // |: 1 [2 e1 :|2] [3 e2 :|3] [4 e3 |:] 5 :|2
    expect(
      order([
        S,
        { ending: [1], repeatEnd: 2 },
        { ending: [2], repeatEnd: 3 },
        { ...S, ending: [3] },
        { repeatEnd: 2 },
      ]),
    ).toEqual([1, 2, 1, 3, 1, 4, 5, 4, 5])
    // |: 1 |: 2 :| [3 e1 :|] [4 e2 :|] 5
    expect(
      order([
        S,
        { ...S, repeatEnd: 2 },
        { ending: [1], repeatEnd: 2 },
        { ending: [2], repeatEnd: 2 },
        {},
      ]),
    ).toEqual([1, 2, 2, 3, 1, 2, 2, 4, 5])
  })

  it('music arrange follows D.C. al Fine and D.S. al Coda', () => {
    const order = (extra: Partial<Bar>[]) =>
      playOrder(extra.map((e) => ({ notes: {}, ...e }) as Bar)).map((p) => p.index + 1)
    // 1 2 [Fine] 3 4 [D.C.]: 1 2 3 4 1 2
    expect(order([{}, { fine: true }, {}, { jump: 'dc' }])).toEqual([1, 2, 3, 4, 1, 2])
    // a repeat is taken the first time only, the volta plays its last ending after the jump
    expect(
      order([
        { repeatStart: true },
        { ending: [1], repeatEnd: 2 },
        { ending: [2], fine: true },
        { jump: 'dc' },
      ]),
    ).toEqual([1, 2, 1, 3, 4, 1, 3])
    // 1 [segno] 2 [to coda] 3 [D.S.] [coda] 4: 1 2 3 2 4
    expect(order([{}, { segno: true, toCoda: true }, { jump: 'ds' }, { coda: true }])).toEqual([
      1, 2, 3, 2, 4,
    ])
  })

  it('music arrange plays chords on one stem and ties each pitch', () => {
    const doc = score([
      [
        { pitch: 60, chord: [64, 67], dur: { base: 2 }, tie: true },
        { pitch: 60, chord: [65], dur: { base: 2 } },
      ],
    ])
    expect(melody(doc).map((e) => [e.pitches[0], e.start, e.dur, e.vel])).toEqual([
      [60, 0, 4, 1],
      [64, 0, 2, 1],
      [67, 0, 2, 1],
      [65, 2, 2, 1],
    ])
    // a tie on some pitches of a chord joins only those
    const partial = score([
      [
        { pitch: 60, chord: [64], dur: { base: 2 }, tie: [60] },
        { pitch: 60, chord: [64], dur: { base: 2 } },
      ],
    ])
    expect(melody(partial).map((e) => [e.pitches[0], e.start, e.dur])).toEqual([
      [60, 0, 4],
      [64, 0, 2],
      [64, 2, 2],
    ])
    expect(serializeText(partial)).toContain('"C4+E4/2~C4 C4+E4/2"')
    expect(
      parseMusicFile(serializeText(partial)).sections[0]!.bars[0]!.notes.melody![0]!.tie,
    ).toEqual([60])
    const moved = ok(doc, [{ op: 'transpose', section: 'a', semitones: 2 }])
    expect(bar(moved, 1)[0]).toMatchObject({ pitch: 62, chord: [66, 69] })
    const set = ok(doc, [{ op: 'setNote', section: 'a', bar: 1, note: 2, chord: ['A4', 'C5'] }])
    expect(bar(set, 1)[1]!.chord).toEqual([69, 72])
  })

  it('music arrange shortens a pickup bar', () => {
    const doc = score([[n(67, 4)], four()], [{ partial: 48 }])
    const arrangement = arrange(doc)
    expect(arrangement.bars.map((b) => [b.start, b.beats])).toEqual([
      [0, 1],
      [1, 4],
    ])
    expect(checkScore(doc).filter((i) => i.severity === 'error')).toEqual([])
    // a 64th fits the tick grid
    const short = ok(doc, [{ op: 'setNote', section: 'a', bar: 1, note: 1, dur: '64' }])
    expect(bar(short, 1)[0]!.dur).toEqual({ base: 64 })
    full(short)
  })

  it('music arrange follows time-signature changes within a section', () => {
    const doc = score(
      [four(), [n(60, 4), n(62, 4), n(64, 4)], four()],
      [{}, { timeSig: [3, 4], chords: [{ beat: 3, symbol: 'G' }] }],
    )
    doc.form = ['a', 'a']
    const arrangement = arrange(doc)
    expect(arrangement.bars.map((b) => [b.start, b.beats])).toEqual([
      [0, 4],
      [4, 3],
      [7, 3],
      [10, 4],
      [14, 3],
      [17, 3],
    ])
    expect(arrangement.chords[0]).toMatchObject({ start: 6 })
    expect(arrangement.totalBeats).toBe(20)
    // each section starts from the global time signature
    expect(sectionContexts(doc, doc.sections[0]!).map((c) => c.ticks)).toEqual([192, 144, 144])
  })

  it('music arrange maps tempo changes, ramps and fermatas to seconds', () => {
    // 120 BPM, then 60 from bar 2
    const change = arrange(score([four(), four()], [{}, { tempo: 60 }]))
    expect(secondsAt(change, 4)).toBeCloseTo(2)
    expect(secondsAt(change, 5)).toBeCloseTo(3)
    expect(beatAt(change, 3)).toBeCloseTo(5)
    // rit. from 120 to 60 over one bar: ∫ 60 / (120 − 15b) db over 0..4 = 4 ln 2
    const ramp = arrange(score([four(), four()], [{ ramp: { bpm: 60, bars: 1 } }]))
    expect(secondsAt(ramp, 4)).toBeCloseTo(4 * Math.LN2, 2)
    expect(secondsAt(ramp, 5) - secondsAt(ramp, 4)).toBeCloseTo(1)
    // a fermata on the first quarter doubles its time
    const fermata = arrange(score([[n(60, 4, { art: ['fermata'] }), n(62, 4), n(64, 2)]]))
    expect(secondsAt(fermata, 1)).toBeCloseTo(1)
    expect(secondsAt(fermata, 2)).toBeCloseTo(1.5)
    // a constant tempo is one segment
    expect(arrange(score([four()])).tempo).toEqual([{ beat: 0, seconds: 0, spb: 0.5 }])
  })

  it('music arrange scales velocities by dynamics and hairpins', () => {
    const doc = score([
      [n(60, 4, { dyn: 'p' }), n(62, 4, { hairpin: 'cresc' }), n(64, 4), n(65, 4, { dyn: 'f' })],
      [n(60, 4, { hairpin: 'dim' }), n(62, 4), n(64, 4, { hairpin: 'end' }), n(65, 4)],
    ])
    close(
      melody(doc).map((e) => e.vel),
      [0.4, 0.4, 0.625, 0.85, 0.85, 0.775, 0.7, 0.7],
    )
    // no mark: full level
    expect(melody(score([four()])).map((e) => e.vel)).toEqual([1, 1, 1, 1])
  })

  it('music arrange shortens staccato, raises accents and holds notes under the pedal', () => {
    const doc = score([
      [
        n(60, 4, { art: ['staccato'], pedal: 'down' }),
        n(62, 4, { art: ['accent'] }),
        n(64, 4, { pedal: 'change' }),
        n(65, 4, { pedal: 'up' }),
      ],
    ])
    const events = melody(doc)
    // the staccato ends at 0.5, held to the change at 2; the accent too; the third to the lift at 3
    expect(events.map((e) => [e.start, e.dur])).toEqual([
      [0, 2],
      [1, 1],
      [2, 1],
      [3, 1],
    ])
    expect(events[1]!.vel).toBeCloseTo(1.3)
  })

  it('music arrange plays grace notes before their main note', () => {
    const doc = score([
      [
        n(60, 4),
        n(74, 8, { grace: 'acciaccatura' }),
        n(72, 4),
        n(74, 8, { grace: 'appoggiatura' }),
        n(72, 4),
        n(71, 4),
      ],
    ])
    expect(melody(doc).map((e) => [e.pitches[0], e.start, e.dur])).toEqual([
      [60, 0, 1],
      [74, 1, 0.125],
      [72, 1.125, 0.875],
      [74, 2, 0.5],
      [72, 2.5, 0.5],
      [71, 3, 1],
    ])
  })

  it('music arrange plays after-graces at the end of the note before them', () => {
    const doc = score([
      [
        n(64, 2),
        n(62, 16, { grace: 'appoggiatura' }),
        n(64, 16, { grace: 'appoggiatura' }),
        n(null, 4),
        n(60, 4),
        n(59, 8, { grace: 'acciaccatura' }),
      ],
    ])
    expect(melody(doc).map((e) => [e.pitches[0], e.start, e.dur])).toEqual([
      [64, 0, 1.5],
      [62, 1.5, 0.25],
      [64, 1.75, 0.25],
      [60, 3, 0.875],
      [59, 3.875, 0.125],
    ])
  })

  it('music arrange plays two voices and joins ties within a voice', () => {
    const doc = score([
      [
        n(72, 2, { tie: true }),
        n(72, 2),
        n(64, 4, { voice: 2, tie: true }),
        n(64, 4, { voice: 2 }),
        n(67, 2, { voice: 2 }),
      ],
      [n(72, 1), n(67, 1, { voice: 2 })],
    ])
    expect(melody(doc).map((e) => [e.pitches[0], e.start, e.dur])).toEqual([
      [72, 0, 4],
      [64, 0, 2],
      [67, 2, 2],
      [72, 4, 4],
      [67, 4, 4],
    ])
    // a tie into the next bar joins across the bar line in its voice
    const across = score([
      [n(60, 2), n(67, 2, { tie: true }), n(48, 1, { voice: 2 })],
      [n(67, 2), n(60, 2), n(48, 1, { voice: 2 })],
    ])
    expect(melody(across).map((e) => [e.pitches[0], e.start, e.dur])).toEqual([
      [60, 0, 2],
      [48, 0, 4],
      [67, 2, 4],
      [48, 4, 4],
      [60, 6, 2],
    ])
  })
})

describe('music schema 2 synth', () => {
  it('music synth places notes through the tempo map', () => {
    const sr = 1000
    const doc = score([four(), four()], [{}, { tempo: 60 }])
    const specs = segmentSpecs(doc, arrange(doc), sr)
    // bar 2 starts after 4 beats at 120 BPM: 2 s; its beats last 1 s
    expect(specs.map((s) => s.start)).toEqual([0, 2000])
    expect(specs[1]!.events.map((e) => [e.offset, e.hold])).toEqual([
      [0, 1],
      [1000, 1],
      [2000, 1],
      [3000, 1],
    ])
    const fermata = score([[n(60, 4, { art: ['fermata'] }), n(62, 4), n(64, 2)]])
    expect(
      segmentSpecs(fermata, arrange(fermata), sr)[0]!.events.map((e) => [e.offset, e.hold]),
    ).toEqual([
      [0, 1],
      [1000, 0.5],
      [1500, 1],
    ])
  })
})
