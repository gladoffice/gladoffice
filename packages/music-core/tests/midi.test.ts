// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  arrange,
  checkScore,
  defaultMaster,
  defaultMix,
  defaultParams,
  parseMusicFile,
  sectionContexts,
  serializeText,
  voiceEvents,
  voicesIn,
  voiceTicks,
  type Bar,
  type MusicDoc,
  type NoteEvent,
} from '../src/index'
import { importMidi, exportMidi } from '../src/interchange/midi'
import { drumKeyForPreset, programForPreset, presetForProgram } from '../src/interchange/gm'
import { DRUM_PRESETS, PRESETS, type InstrumentPreset } from '../src/model'

type Wire = { at: number; data: number[] }
const be = (n: number, length: number): number[] =>
  Array.from({ length }, (_, i) => Math.floor(n / 256 ** (length - 1 - i)) % 256)
function vlq(value: number): number[] {
  const bytes = [value & 127]
  while ((value = Math.floor(value / 128))) bytes.unshift((value & 127) | 128)
  return bytes
}
const text = (s: string) => [...new TextEncoder().encode(s)]
const meta = (kind: number, data: number[]) => [255, kind, ...vlq(data.length), ...data]
const name = (s: string): Wire => ({ at: 0, data: meta(3, text(s)) })
const tempo = (at: number, bpm: number): Wire => ({
  at,
  data: meta(0x51, be(Math.round(60_000_000 / bpm), 3)),
})
const meter = (at: number, n: number, d: number): Wire => ({
  at,
  data: meta(0x58, [n, Math.log2(d), 24, 8]),
})
const key = (at: number, sf: number, minor = 0): Wire => ({
  at,
  data: meta(0x59, [sf & 255, minor]),
})
const note = (start: number, end: number, pitch: number, channel = 0, vel = 100): Wire[] => [
  { at: start, data: [0x90 | channel, pitch, vel] },
  { at: end, data: [0x80 | channel, pitch, 0] },
]
function smf(tracks: Wire[][], format = 1, ppq = 480, end = 1920): Uint8Array {
  const chunks = tracks.flatMap((events) => {
    const sorted = [
      ...events,
      { at: Math.max(end, ...events.map((e) => e.at)), data: meta(47, []) },
    ].sort((a, b) => a.at - b.at)
    let previous = 0
    const bytes = sorted.flatMap((e) => {
      const out = [...vlq(e.at - previous), ...e.data]
      previous = e.at
      return out
    })
    return [...text('MTrk'), ...be(bytes.length, 4), ...bytes]
  })
  return Uint8Array.from([
    ...text('MThd'),
    0,
    0,
    0,
    6,
    ...be(format, 2),
    ...be(tracks.length, 2),
    ...be(ppq, 2),
    ...chunks,
  ])
}
/** Independent byte reader checks the exported wire, without calling the importer. */
function readWire(bytes: Uint8Array) {
  let offset = 0
  const take = (n: number) => [...bytes.slice(offset, (offset += n))]
  const uint = (n: number) => take(n).reduce((a, b) => a * 256 + b, 0)
  const variable = () => {
    let value = 0,
      b: number
    do {
      b = uint(1)
      value = value * 128 + (b & 127)
    } while (b & 128)
    return value
  }
  expect(take(4)).toEqual(text('MThd'))
  expect(uint(4)).toBe(6)
  const format = uint(2),
    count = uint(2),
    ppq = uint(2)
  const tracks: { at: number; status: number; kind?: number; data: number[] }[][] = []
  for (let i = 0; i < count; i++) {
    expect(take(4)).toEqual(text('MTrk'))
    const length = uint(4),
      until = offset + length
    let at = 0
    const events = []
    while (offset < until) {
      at += variable()
      const status = uint(1)
      if (status === 255) {
        const kind = uint(1)
        events.push({ at, status, kind, data: take(variable()) })
      } else {
        expect(status).toBeGreaterThanOrEqual(0x80)
        events.push({ at, status, data: take((status & 0xe0) === 0xc0 ? 1 : 2) })
      }
    }
    expect(offset).toBe(until)
    expect(events.at(-1)).toMatchObject({ status: 255, kind: 47 })
    tracks.push(events)
  }
  expect(offset).toBe(bytes.length)
  return { format, ppq, tracks }
}
const n = (
  pitch: number | null,
  base: NoteEvent['dur']['base'],
  extra: Partial<NoteEvent> = {},
): NoteEvent => ({ pitch, dur: { base }, ...extra })
function score(bars: Bar[]): MusicDoc {
  return {
    format: 'gladmusic',
    schema: 2,
    meta: { title: 'Format feature test' },
    global: { bpm: 120, key: 'C major', timeSig: [4, 4] },
    seed: 1,
    sections: [{ id: 'score', name: 'Score', bars }],
    form: ['score'],
    tracks: [
      {
        id: 'p',
        name: 'Piano',
        kind: 'notes',
        instrument: { preset: 'epiano', params: defaultParams('epiano') },
        mix: defaultMix(),
      },
    ],
    master: defaultMaster(),
  }
}
function full(doc: MusicDoc) {
  expect(checkScore(doc).filter((i) => i.severity === 'error')).toEqual([])
  for (const section of doc.sections) {
    const contexts = sectionContexts(doc, section)
    section.bars.forEach((b, i) => {
      for (const events of Object.values(b.notes))
        for (const voice of voicesIn(events))
          expect(voiceTicks(voiceEvents(events, voice))).toBe(contexts[i]!.ticks)
    })
  }
  expect(() => parseMusicFile(serializeText(doc))).not.toThrow()
}
const played = (doc: MusicDoc) =>
  arrange(doc)
    .tracks.flatMap((t) =>
      t.events.flatMap((e) => e.pitches.map((pitch) => ({ start: e.start, dur: e.dur, pitch }))),
    )
    .sort((a, b) => a.start - b.start || a.pitch - b.pitch)

describe('Standard MIDI File interchange', () => {
  it('music MIDI maps every preset and GM family deterministically', () => {
    const presets = [
      'epiano',
      'bell',
      'organ',
      'pluck',
      'bass',
      'stringPad',
      'stringPad',
      'squareLead',
      'squareLead',
      'squareLead',
      'squareLead',
      'pad',
      'pad',
      'pluck',
      'bell',
      'epiano',
    ] as const
    // a program with no exact preset falls back to its family's first preset
    const exact = new Set(
      Object.keys(PRESETS).flatMap((p) => {
        const program = programForPreset(p as InstrumentPreset)
        return presetForProgram(program, 0) === p ? [program] : []
      }),
    )
    for (const program of [15, 76, 78, 79, 96, 112, 127])
      expect(presets).toContain(presetForProgram(program, 0))
    for (const preset of Object.keys(PRESETS) as InstrumentPreset[]) {
      expect(programForPreset(preset)).toBeGreaterThanOrEqual(0)
      expect(programForPreset(preset)).toBeLessThan(128)
      if (DRUM_PRESETS.includes(preset)) expect(drumKeyForPreset(preset)).toBeDefined()
    }
    for (const preset of new Set(presets))
      expect(presetForProgram(programForPreset(preset), 0)).toBe(preset)
    expect(exact.size).toBeGreaterThan(50)
    for (const [program, preset] of [
      [0, 'piano'],
      [24, 'nylonGuitar'],
      [40, 'violin'],
      [56, 'trumpet'],
      [73, 'flute'],
      [107, 'koto'],
      [114, 'steelpan'],
    ] as const)
      expect(presetForProgram(program, 0)).toBe(preset)
    for (const [preset, keys] of [
      ['kick', [35, 36]],
      ['snare', [38, 40]],
      ['hat', [42, 44, 46]],
    ] as const) {
      expect(programForPreset(preset)).toBe(0)
      keys.forEach((p) => expect(presetForProgram(p, 9)).toBe(preset))
    }
  })
  it('music MIDI reads running status, sysex and type 0 channels', () => {
    const { doc, report } = importMidi(
      smf(
        [
          [
            name('Wire features'),
            { at: 0, data: [0xc0, 16] },
            { at: 0, data: [0xf0, 3, 0x7d, 0, 0xf7] },
            { at: 0, data: [0x90, 60, 127] },
            { at: 240, data: [60, 0] },
            ...note(480, 960, 64, 1, 64),
          ],
        ],
        0,
      ),
    )
    expect(doc.meta.title).toBe('Wire features')
    expect(doc.tracks).toHaveLength(2)
    expect(doc.tracks[0]!.instrument.preset).toBe('organ')
    expect(doc.sections[0]!.bars[0]!.notes[doc.tracks[1]!.id]![1]!.vel).toBe(0.5)
    expect(played(doc)).toEqual([
      { start: 0, dur: 0.5, pitch: 60 },
      { start: 1, dur: 1, pitch: 64 },
    ])
    expect(report.some((r) => /sysex/i.test(r.what))).toBe(true)
    full(doc)
  })
  it('music MIDI splits type 1 tracks by source track and channel', () => {
    const { doc, report } = importMidi(
      smf([
        [name('Conductor'), { at: 0, data: [0xc2, 24] }],
        [name('Part'), ...note(0, 480, 60, 2), ...note(480, 960, 62, 3)],
        [...note(960, 1440, 64, 2), { at: 1440, data: [0xc2, 16] }, ...note(1440, 1920, 65, 2)],
      ]),
      { title: 'Chosen title' },
    )
    expect(doc.meta.title).toBe('Chosen title')
    expect(doc.tracks.map((t) => [t.name, t.instrument.preset])).toEqual([
      ['Part', 'nylonGuitar'],
      ['Part', 'piano'],
      ['Acoustic Guitar (nylon)', 'nylonGuitar'],
      ['Drawbar Organ', 'organ'],
    ])
    expect(report.some((r) => /program change/i.test(r.what))).toBe(false)
    full(doc)
  })
  it('music MIDI gives the notes after a program change to a track of the new instrument', () => {
    const pedal = (at: number, value: number) => ({ at, data: [0xb0, 64, value] })
    const program = (at: number, value: number) => ({ at, data: [0xc0, value] })
    const { doc } = importMidi(
      smf([
        [
          name('Keys'),
          pedal(0, 127),
          ...note(0, 480, 60),
          pedal(480, 0),
          program(480, 16),
          ...note(480, 960, 62),
          // another program of the first instrument is the first instrument again
          program(960, 1),
          ...note(960, 1440, 64),
        ],
      ]),
    )
    expect(doc.tracks.map((t) => [t.id, t.name, t.instrument.preset])).toEqual([
      ['midi-1-1', 'Keys', 'piano'],
      ['midi-1-1-organ', 'Keys — Drawbar Organ', 'organ'],
    ])
    const notes = doc.sections[0]!.bars[0]!.notes
    const pitches = (id: string) => notes[id]!.flatMap((e) => e.pitch ?? [])
    expect([pitches('midi-1-1'), pitches('midi-1-1-organ')]).toEqual([[60, 64], [62]])
    // the pedal goes with the notes it holds
    expect(notes['midi-1-1']![0]!.pedal).toBe('down')
    expect(notes['midi-1-1-organ']!.some((e) => e.pedal || e.pedalAt)).toBe(false)
    full(doc)

    // pizzicato and tremolo strings are how a string part plays, not another instrument
    const strings = importMidi(
      smf([[program(0, 40), ...note(0, 480, 60), program(480, 45), ...note(480, 960, 62)]]),
    )
    expect(strings.doc.tracks.map((t) => t.instrument.preset)).toEqual(['violin'])
    expect(strings.report.some((r) => /program change/i.test(r.what))).toBe(true)
    // where the tracks would not fit in a score, each channel keeps its first instrument
    const many = Array.from({ length: 40 }, () => [
      program(0, 0),
      ...note(0, 480, 60),
      program(480, 16),
      ...note(480, 960, 62),
    ])
    expect(importMidi(smf(many)).doc.tracks).toHaveLength(40)
    // 63 parts and the organ just fit: pizzicato takes no track of its own
    const fits = [
      [program(0, 40), ...note(0, 480, 60), program(480, 45), ...note(480, 960, 62)],
      many[0]!,
      ...Array.from({ length: 61 }, () => note(0, 480, 60)),
    ]
    expect(importMidi(smf(fits)).doc.tracks).toHaveLength(64)
  })
  it('music MIDI refuses type 2, SMPTE and malformed files clearly', () => {
    expect(() => importMidi(smf([[]], 2))).toThrow(/type 2.*type 0 or 1/i)
    expect(() => importMidi(smf([[]], 0, 0xe728))).toThrow(/SMPTE.*PPQ/i)
    expect(() => importMidi(new Uint8Array([1, 2]))).toThrow(/MIDI.*(header|truncated)/i)
    expect(() => importMidi(smf([[...note(0, 480, 60)]]).slice(0, -1))).toThrow(/truncated/i)
    expect(() => importMidi(smf([[{ at: 0, data: [60, 100] }]], 0))).toThrow(/running status/i)
    expect(() => importMidi(smf([[{ at: 0, data: [0x90, 60, 200] }]], 0))).toThrow(/data byte/i)
    expect(() => importMidi(smf([[]], 0, 0))).toThrow(/PPQ/i)
  })
  it('music MIDI refuses more than 200,000 notes before notating them', () => {
    // 200,001 note-ons at one time (an 800 KB file): about 1.2 KB of memory each once notated
    const events = new Uint8Array(200_001 * 4)
    for (let i = 0; i < 200_001; i++) events.set([0, 0x90, 60, 100], i * 4)
    const end = [0, 255, 47, 0]
    const bytes = new Uint8Array([
      ...text('MThd'),
      ...be(6, 4),
      ...be(0, 2),
      ...be(1, 2),
      ...be(480, 2),
      ...text('MTrk'),
      ...be(events.length + end.length, 4),
      ...events,
      ...end,
    ])
    expect(() => importMidi(bytes)).toThrow(/more than 200,000 notes.*split/i)
  })
  it('music MIDI imports tempo, meter, key changes and explicit pickups', () => {
    const { doc, report } = importMidi(
      smf(
        [
          [
            meter(0, 4, 4),
            tempo(0, 120),
            key(0, -2),
            ...note(240, 480, 60),
            meter(480, 4, 4),
            tempo(600, 90),
            key(480, 1, 1),
            ...note(480, 960, 62),
            meter(2400, 3, 8),
            ...note(2400, 2640, 64),
          ],
        ],
        1,
        480,
        3120,
      ),
    )
    expect(doc.global).toEqual({ bpm: 120, key: 'Bb major', timeSig: [4, 4] })
    const bars = doc.sections[0]!.bars
    expect(bars[0]!.partial).toBe(48)
    // the tempo inside bar 2 stays at its tick (schema 3 tempoAt)
    expect(bars[1]!.tempo).toBeUndefined()
    expect(bars[1]!.tempoAt).toHaveLength(1)
    expect(bars[1]!.tempoAt![0]!.at).toBe(12)
    expect(bars[1]!.tempoAt![0]!.bpm).toBeCloseTo(90, 3)
    expect(bars[1]!.key).toBe('E minor')
    expect(bars[2]!.timeSig).toEqual([3, 8])
    expect(report.some((r) => /tempo/.test(r.what))).toBe(false)
    full(doc)
    expect(
      importMidi(smf([[...note(240, 480, 60)]])).doc.sections[0]!.bars[0]!.partial,
    ).toBeUndefined()
    const unsupported = importMidi(smf([[meter(0, 4, 16), ...note(0, 240, 60)]], 0))
    expect(unsupported.report.some((r) => /denominator 16/.test(r.what))).toBe(true)
    full(unsupported.doc)
  })
  it('music MIDI quantizes early and late notes and reports moved endpoints', () => {
    const { doc, report } = importMidi(
      smf([[...note(3, 477, 60), ...note(491, 961, 62), ...note(1090, 1420, 64)]]),
    )
    expect(played(doc)).toEqual([
      { start: 0, dur: 1, pitch: 60 },
      { start: 1, dur: 1, pitch: 62 },
      { start: 2.25, dur: 0.75, pitch: 64 },
    ])
    expect(report.some((r) => /onset.*moved/.test(r.what))).toBe(true)
    expect(report.some((r) => /end.*moved/.test(r.what))).toBe(true)
    full(doc)
  })
  it('music MIDI detects triplets and closes every tuplet group', () => {
    const { doc } = importMidi(
      smf([
        [
          ...note(0, 160, 60),
          ...note(160, 320, 62),
          ...note(320, 480, 64),
          ...note(480, 560, 65),
          ...note(560, 640, 67),
          ...note(640, 720, 69),
          ...note(720, 800, 71),
          ...note(800, 880, 72),
          ...note(880, 960, 74),
          ...note(0, 1920, 48),
        ],
      ]),
    )
    const events = doc.sections[0]!.bars[0]!.notes[doc.tracks[0]!.id]!
    expect(events.filter((e) => e.tuplet).map((e) => e.tuplet)).toContainEqual({
      n: 3,
      m: 2,
      unit: 8,
    })
    expect(events.filter((e) => e.tuplet).map((e) => e.tuplet)).toContainEqual({
      n: 3,
      m: 2,
      unit: 16,
    })
    expect(
      played(doc)
        .filter((e) => e.pitch !== 48)
        .map((e) => Math.round(e.start * 480)),
    ).toEqual([0, 160, 320, 480, 560, 640, 720, 800, 880])
    expect(played(doc).find((e) => e.pitch === 48)).toEqual({ start: 0, dur: 4, pitch: 48 })
    full(doc)
  })
  it('music MIDI combines chords, fills eight voices and drops the shortest ninth overlap', () => {
    const { doc, report } = importMidi(
      smf(
        [
          [
            ...note(0, 2400, 60),
            ...note(0, 2400, 64),
            ...note(0, 960, 67),
            ...note(120, 1440, 69),
            ...note(240, 1920, 71),
            ...note(360, 720, 72),
            ...note(480, 1800, 74),
            ...note(600, 1680, 76),
            ...note(600, 1560, 77),
            ...note(600, 1440, 79),
          ],
        ],
        0,
        480,
        3840,
      ),
    )
    expect(played(doc).map((e) => e.pitch)).toEqual([60, 64, 67, 69, 71, 74, 76, 77, 79])
    expect(
      doc.sections[0]!.bars[0]!.notes[doc.tracks[0]!.id]!.some((e) => e.chord?.includes(64)),
    ).toBe(true)
    expect(
      Math.max(...doc.sections[0]!.bars[0]!.notes[doc.tracks[0]!.id]!.map((e) => e.voice ?? 1)),
    ).toBe(8)
    expect(report.some((r) => /eight voices.*shortest.*72/i.test(r.what))).toBe(true)
    expect(played(doc).find((e) => e.pitch === 60)!.dur).toBe(5)
    full(doc)
    const large = importMidi(
      smf([[...Array.from({ length: 20 }, (_, i) => note(0, 480, 50 + i)).flat()]], 0),
    ).doc
    expect(played(large).map((e) => e.pitch)).toEqual(Array.from({ length: 20 }, (_, i) => 50 + i))
    full(large)
  })
  it('music MIDI keeps mapped percussion beyond kick, snare and hat', () => {
    const keys = [39, 45, 49, 51, 52, 54, 56, 60, 63, 70, 76, 81]
    const { doc } = importMidi(smf([keys.flatMap((key) => note(480, 600, key, 9))]))
    full(doc)
    const hits = readWire(exportMidi(doc).bytes)
      .tracks.flat()
      .filter((e) => e.status === 0x99 && e.at === 480)
      .map((e) => e.data[0])
    expect(hits.sort()).toEqual(keys)
  })

  it('music MIDI imports drum hits as per-bar auto patterns', () => {
    const { doc, report } = importMidi(
      smf(
        [
          [
            ...note(0, 120, 35, 9),
            ...note(1920, 2040, 36, 9, 64),
            ...note(480, 600, 38, 9),
            ...note(960, 1080, 40, 9),
            ...note(0, 120, 42, 9),
            ...note(240, 360, 44, 9),
            ...note(720, 840, 46, 9),
            ...note(0, 120, 75, 9),
            ...note(480, 600, 75, 9),
          ],
        ],
        0,
        480,
        3840,
      ),
    )
    expect(doc.tracks.map((t) => [t.kind, t.role, t.instrument.preset])).toEqual([
      ['auto', 'drums', 'kick'],
      ['auto', 'drums', 'snare'],
      ['auto', 'drums', 'hat'],
    ])
    const kick = doc.tracks[0]!.id
    expect(doc.sections[0]!.bars[1]!.patterns![kick]).toMatchObject({
      role: 'drums',
      steps: [0.5, ...Array(15).fill(0)],
    })
    expect(report.filter((r) => /drum note 75/.test(r.what))).toHaveLength(1)
    expect(arrange(doc).tracks.map((t) => t.events.length)).toEqual([2, 2, 3])
    full(doc)
  })
  it('music MIDI attaches pedal and reports dropped controllers once per track', () => {
    const cc = (at: number, control: number, value: number): Wire => ({
      at,
      data: [0xb0, control, value],
    })
    const { doc, report } = importMidi(
      smf([
        [
          name('Pedal feature'),
          ...note(0, 480, 60),
          ...note(480, 960, 62),
          ...note(960, 1440, 64),
          cc(0, 64, 127),
          cc(1000, 64, 0),
          cc(0, 1, 100),
          cc(120, 7, 80),
          { at: 0, data: [0xe0, 0, 64] },
          { at: 120, data: [0xe0, 1, 64] },
          { at: 0, data: [0xd0, 10] },
          { at: 120, data: [0xa0, 60, 10] },
        ],
      ]),
    )
    const events = doc.sections[0]!.bars[0]!.notes[doc.tracks[0]!.id]!
    expect(events[0]!.pedal).toBe('down')
    // the lift falls inside the third note and keeps its time
    expect(events[2]!.pedal).toBeUndefined()
    expect(events[2]!.pedalAt).toEqual([{ at: 4, pedal: 'up' }])
    expect(played(doc)[0]!.dur).toBeCloseTo(2 + 4 / 48, 9)
    for (const category of ['controllers', 'pitch bend', 'aftertouch'])
      expect(report.filter((r) => r.kind === 'dropped' && r.what.includes(category))).toHaveLength(
        1,
      )
    expect(report.some((r) => /pedal/i.test(r.what))).toBe(false)
    full(doc)
  })
  it('music MIDI export writes pedal marks inside a note at their own time', () => {
    const cc = (at: number, value: number): Wire => ({ at, data: [0xb0, 64, value] })
    const doc = importMidi(
      smf([[...note(0, 480, 60), ...note(480, 960, 62), cc(240, 127), cc(720, 0)]]),
    ).doc
    const again = importMidi(exportMidi(doc).bytes).doc
    const events = (d: MusicDoc) => d.sections[0]!.bars[0]!.notes[d.tracks[0]!.id]!
    expect(events(again)[0]!.pedalAt).toEqual(events(doc)[0]!.pedalAt)
    expect(events(again)[1]!.pedalAt).toEqual(events(doc)[1]!.pedalAt)
    expect(played(again)).toEqual(played(doc))
  })
  it('music MIDI keeps pedal and mid-bar tempo times exactly', () => {
    const cc = (at: number, value: number): Wire => ({ at, data: [0xb0, 64, value] })
    const { doc, report } = importMidi(
      smf([
        [
          tempo(0, 100),
          ...note(0, 960, 60),
          ...note(240, 480, 64),
          cc(240, 127),
          cc(600, 0),
          cc(600, 127),
          tempo(720, 50),
          tempo(1440, 60),
          cc(1920, 0),
        ],
      ]),
    )
    expect(report).toEqual([
      { kind: 'approximated', part: 'Track 1', what: 'GM Acoustic Grand Piano mapped to piano' },
    ])
    const bar = doc.sections[0]!.bars[0]!
    const events = bar.notes[doc.tracks[0]!.id]!
    // the press starts with the second voice's note; the lift and press inside the half note
    expect(events.find((e) => e.pitch === 64)!.pedal).toBe('down')
    expect(events[0]!.pedalAt).toEqual([{ at: 60, pedal: 'change' }])
    expect(bar.tempoAt).toEqual([
      { at: 72, bpm: 50 },
      { at: 144, bpm: 60 },
    ])
    full(doc)
  })
  it('music MIDI rounds tempo across a bar line without changing the preceding bar', () => {
    const { doc } = importMidi(
      smf([[tempo(0, 120), tempo(1919, 100), ...note(0, 3840, 62), tempo(3840, 120)]]),
    )
    for (const score of [doc, importMidi(exportMidi(doc).bytes).doc]) {
      expect(arrange(score).tempo.map((t) => [t.beat, t.spb])).toEqual([
        [0, 0.5],
        [4, 0.6],
      ])
    }
  })

  it('music MIDI keeps a short final note that snaps to the score end', () => {
    const { doc } = importMidi(smf([[...note(0, 480, 60), ...note(1910, 1920, 65)]]))
    for (const score of [doc, importMidi(exportMidi(doc).bytes).doc]) {
      expect(played(score)).toEqual([
        { start: 0, dur: 1, pitch: 60 },
        { start: 3.75, dur: 0.25, pitch: 65 },
      ])
    }
  })

  it('music MIDI round-trips grid notes, tempo, meter and keys', () => {
    const doc = score([
      {
        notes: {
          p: [n(60, 2, { chord: [64, 67] }), n(72, 2, { tie: true }), n(48, 1, { voice: 2 })],
        },
      },
      {
        timeSig: [3, 4],
        key: 'D minor',
        tempo: 80,
        notes: {
          p: [
            n(72, 4),
            n(62, 8, { tuplet: { n: 3, m: 2, unit: 8 } }),
            n(64, 8),
            n(65, 8),
            n(67, 4),
          ],
        },
      },
      { timeSig: [2, 4], tempo: 150, key: 'G major', notes: { p: [n(60, 2)] } },
    ])
    const exported = exportMidi(doc),
      wire = readWire(exported.bytes)
    expect([wire.format, wire.ppq, wire.tracks.length]).toEqual([1, 480, 2])
    const imported = importMidi(exported.bytes).doc
    expect(played(imported)).toEqual(played(doc))
    expect(arrange(imported).bars.map((b) => [b.start, b.beats, b.timeSig, b.key])).toEqual(
      arrange(doc).bars.map((b) => [b.start, b.beats, b.timeSig, b.key]),
    )
    expect(arrange(imported).tempo).toEqual(arrange(doc).tempo)
    full(imported)
  })
  it('music MIDI exports the unchanged morning-light file as a valid SMF', () => {
    const source = readFileSync(
        new URL('../../../fixtures/music/morning-light.gladmusic', import.meta.url),
      ),
      doc = parseMusicFile(source)
    const { bytes, report } = exportMidi(doc),
      wire = readWire(bytes),
      arr = arrange(doc)
    expect(wire.tracks).toHaveLength(doc.tracks.length + 1)
    arr.tracks.forEach(({ track, events }, i) => {
      const ons = wire.tracks[i + 1]!.filter((e) => (e.status & 0xf0) === 0x90)
      expect(ons).toHaveLength(events.reduce((sum, e) => sum + e.pitches.length, 0))
      expect(wire.tracks[i + 1]!.filter((e) => (e.status & 0xf0) === 0x80)).toHaveLength(ons.length)
      expect(ons.every((e) => e.data[1]! >= 1 && e.data[1]! <= 127)).toBe(true)
      const channel = ons[0]!.status & 15
      expect(channel === 9).toBe(track.role === 'drums')
      if (channel === 9) expect(new Set(ons.map((e) => e.data[0])).size).toBe(1)
    })
    expect(report.some((r) => /chord symbols/.test(r.what))).toBe(true)
    full(importMidi(bytes).doc)
  })
  it('music MIDI exports arranged repeats, expressions, pedal and stepped tempo', () => {
    const doc = score([
      {
        repeatStart: true,
        notes: {
          p: [
            n(60, 4, { dyn: 'p', pedal: 'down', art: ['staccato', 'fermata'] }),
            n(62, 4, { art: ['accent'] }),
            n(64, 4, { pedal: 'change' }),
            n(65, 4, { pedal: 'up' }),
          ],
        },
      },
      { repeatEnd: 2, ramp: { bpm: 90, bars: 1 }, notes: { p: [n(67, 1)] } },
    ])
    const wire = readWire(exportMidi(doc).bytes),
      arr = arrange(doc),
      tempos = wire.tracks[0]!.filter((e) => e.kind === 0x51)
    expect(tempos.map((e) => e.at)).toEqual(arr.tempo.map((t) => Math.round(t.beat * 480)))
    tempos.forEach((e, i) =>
      expect(e.data.reduce((a, b) => a * 256 + b, 0)).toBe(Math.round(arr.tempo[i]!.spb * 1e6)),
    )
    expect(
      wire.tracks[1]!.filter((e) => (e.status & 0xf0) === 0x90).map((e) => [
        e.at,
        e.data[0],
        e.data[1],
      ]),
    ).toEqual(
      arr.tracks[0]!.events.map((e) => [
        Math.round(e.start * 480),
        e.pitches[0],
        Math.max(1, Math.min(127, Math.round(e.vel * 127))),
      ]),
    )
    expect(
      wire.tracks[1]!.filter((e) => (e.status & 0xf0) === 0xb0).map((e) => [e.at, e.data]),
    ).toEqual([
      [0, [64, 127]],
      [960, [64, 0]],
      [960, [64, 127]],
      [1440, [64, 0]],
      [3840, [64, 127]],
      [4800, [64, 0]],
      [4800, [64, 127]],
      [5280, [64, 0]],
    ])
  })
  it('music MIDI reports format losses (lyrics too) and refuses exhausted melodic channels', () => {
    const doc = score([{ chords: [{ beat: 1, symbol: 'C' }], notes: { p: [n(60, 1)] } }])
    doc.tracks[0]!.mix.pan = 0.5
    const report = exportMidi(doc).report
    expect(report.some((r) => /chord symbols/.test(r.what))).toBe(true)
    expect(report.some((r) => /mix/.test(r.what))).toBe(true)
    expect(report.some((r) => /lyrics/.test(r.what))).toBe(false)
    doc.lyrics = { default: 'en', versions: { en: { lang: 'en' } } }
    doc.sections[0]!.bars[0]!.notes.p![0]!.lyric = [{ text: 'la', version: 'en' }]
    expect(exportMidi(doc).report).toContainEqual(
      expect.objectContaining({
        kind: 'dropped',
        what: expect.stringMatching(/^lyrics are not written/),
      }),
    )
    doc.tracks = Array.from({ length: 16 }, (_, i) => ({ ...doc.tracks[0]!, id: `p${i}` }))
    expect(() => exportMidi(doc)).toThrow(/15 melodic tracks/i)
  })
  it('music MIDI preserves partial triplet beats and completing bars', () => {
    const { doc } = importMidi(
      smf(
        [
          [
            meter(0, 4, 4),
            ...note(0, 80, 60),
            ...note(80, 160, 62),
            ...note(160, 240, 64),
            ...note(240, 320, 65),
            ...note(320, 360, 67),
            meter(360, 4, 4),
            ...note(360, 2280, 69),
          ],
        ],
        0,
        480,
        2280,
      ),
    )
    expect(doc.sections[0]!.bars[0]!.partial).toBe(36)
    expect(
      played(doc)
        .slice(0, 5)
        .map((e) => e.start * 48),
    ).toEqual([0, 8, 16, 24, 32])
    full(doc)
    const pickup = score([
      { partial: 48, notes: { p: [n(60, 4)] } },
      { partial: 144, notes: { p: [n(62, 2), n(64, 4)] } },
    ])
    const imported = importMidi(exportMidi(pickup).bytes).doc
    expect(imported.sections[0]!.bars.map((b) => b.partial)).toEqual([48, 144])
    expect(played(imported)).toEqual(played(pickup))
    full(imported)
  })

  it('music MIDI handles silent files, collapsed notes and missing offs', () => {
    const silent = importMidi(smf([[]], 0)).doc
    expect(played(silent)).toEqual([])
    full(silent)
    const result = importMidi(
      smf(
        [[...note(0, 1, 60), { at: 240, data: [0x80, 72, 0] }, { at: 480, data: [0x90, 64, 100] }]],
        0,
      ),
    )
    expect(played(result.doc)).toEqual([
      { start: 0, dur: 0.25, pitch: 60 },
      { start: 1, dur: 3, pitch: 64 },
    ])
    expect(result.report.some((r) => /collapsed note duration/.test(r.what))).toBe(true)
    expect(result.report.some((r) => /unmatched note off/.test(r.what))).toBe(true)
    expect(result.report.some((r) => /has no off/.test(r.what))).toBe(true)
    full(result.doc)
  })

  it('music MIDI keeps simultaneous unisons in separate voices', () => {
    const { doc } = importMidi(smf([[...note(0, 480, 60), ...note(0, 480, 60, 0, 50)]]))
    expect(played(doc)).toEqual(Array(2).fill({ start: 0, dur: 1, pitch: 60 }))
    full(doc)
  })

  it('music MIDI pairs repeated same-key ons with offs in arrival order', () => {
    // a key struck again before its off, as a DAW or a pedalled take writes it: the first
    // off closes the first strike, so the second strike keeps its own, later release
    const { doc, report } = importMidi(
      smf(
        [
          [
            { at: 0, data: [0x90, 60, 100] },
            { at: 480, data: [0x90, 60, 50] },
            { at: 960, data: [0x80, 60, 0] },
            { at: 1920, data: [0x80, 60, 0] },
          ],
        ],
        0,
      ),
    )
    // last-in pairing would give the first strike 4 beats and the second 1
    expect(played(doc)).toEqual([
      { start: 0, dur: 2, pitch: 60 },
      { start: 1, dur: 3, pitch: 60 },
    ])
    expect(report.some((r) => /unmatched note off|has no off/.test(r.what))).toBe(false)
    full(doc)
  })

  it('music MIDI writes offs before ons at equal times', () => {
    // a repeated key: its off and the next on share a tick, and a synthesizer that read the
    // on first would cut the new note at once
    const doc = score([{ notes: { p: [n(60, 4), n(60, 4), n(62, 4), n(62, 4)] } }])
    const notes = readWire(exportMidi(doc).bytes)
      .tracks[1]!.filter((e) => [0x80, 0x90].includes(e.status & 0xf0))
      .map((e) => [e.at, (e.status & 0xf0) === 0x90 ? 'on' : 'off', e.data[0]])
    expect(notes).toEqual([
      [0, 'on', 60],
      [480, 'off', 60],
      [480, 'on', 60],
      [960, 'off', 60],
      [960, 'on', 62],
      [1440, 'off', 62],
      [1440, 'on', 62],
      [1920, 'off', 62],
    ])
  })

  it('music MIDI retains the longer overlap and keeps chord velocities', () => {
    const { doc, report } = importMidi(
      smf(
        [
          [
            ...note(0, 960, 60),
            ...note(0, 1920, 62, 0, 50),
            ...note(0, 1920, 63, 0, 127),
            ...note(120, 1920, 64),
            ...note(240, 1920, 65),
            ...note(360, 1920, 67),
            ...[69, 71, 72, 74].flatMap((p, i) => note(480, 1920 - 120 * i, p)),
          ],
        ],
        0,
      ),
    )
    expect(played(doc).map((e) => e.pitch)).toEqual([62, 63, 64, 65, 67, 69, 71, 72, 74])
    expect(report.some((r) => /velocit/.test(r.what))).toBe(false)
    const chord = doc.sections[0]!.bars[0]!.notes[doc.tracks[0]!.id]!.find((e) => e.pitch === 62)!
    expect(chord).toMatchObject({ chord: [63], vel: 0.39, chordVel: [1] })
    const events = arrange(doc).tracks[0]!.events
    expect(events.find((e) => e.pitches[0] === 62)!.vel).toBe(0.39)
    expect(events.find((e) => e.pitches[0] === 63)!.vel).toBe(1)
    full(doc)
  })

  it('music MIDI shares sustain across source tracks and exports the final lift', () => {
    const { doc } = importMidi(
      smf([
        [
          { at: 0, data: [0xb0, 64, 127] },
          { at: 960, data: [0xb0, 64, 0] },
        ],
        [...note(0, 480, 60), ...note(960, 1440, 62)],
      ]),
    )
    expect(played(doc)[0]).toEqual({ start: 0, dur: 2, pitch: 60 })
    full(doc)
    const open = score([{ notes: { p: [n(60, 4, { pedal: 'down' }), n(null, 2), n(null, 4)] } }])
    const wire = readWire(exportMidi(open).bytes)
    expect(
      wire.tracks[1]!.filter((e) => (e.status & 0xf0) === 0xb0).map((e) => [e.at, e.data]),
    ).toEqual([
      [0, [64, 127]],
      [1920, [64, 0]],
    ])
    // the quarter note ends at its written length; CC64 holds it to the lift
    expect(wire.tracks[1]!.find((e) => (e.status & 0xf0) === 0x80)!.at).toBe(480)
  })

  it('music MIDI writes notes at their written lengths under the pedal, so a re-import keeps every note', () => {
    // the pedal holds every note to the end of the piece in playback; the file carries
    // that as CC64, not as notes lengthened into each other (the same key struck again
    // while held read back as overlaps, and notes were dropped)
    const doc = score([
      { notes: { p: [n(60, 4, { pedal: 'down' }), n(60, 4), n(62, 4), n(60, 4)] } },
      { notes: { p: [n(64, 4), n(60, 4), n(64, 4), n(65, 4)] } },
    ])
    const held = played(doc)
    // playback still sounds the notes until the pedal lifts at the end
    expect(held.map((e) => e.start + e.dur)).toEqual(held.map(() => 8))
    const wire = readWire(exportMidi(doc).bytes)
    const ons = wire.tracks[1]!.filter((e) => (e.status & 0xf0) === 0x90)
    const offs = wire.tracks[1]!.filter((e) => (e.status & 0xf0) === 0x80)
    expect(ons.map((e) => e.at)).toEqual([0, 480, 960, 1440, 1920, 2400, 2880, 3360])
    expect(offs.map((e) => e.at)).toEqual([480, 960, 1440, 1920, 2400, 2880, 3360, 3840])
    expect(
      wire.tracks[1]!.filter((e) => (e.status & 0xf0) === 0xb0).map((e) => [e.at, e.data]),
    ).toEqual([
      [0, [64, 127]],
      [3840, [64, 0]],
    ])
    const back = importMidi(exportMidi(doc).bytes).doc
    expect(played(back).map((e) => e.pitch)).toEqual(held.map((e) => e.pitch))
    expect(played(back).map((e) => e.start + e.dur)).toEqual(held.map(() => 8))
  })

  it('music MIDI allocates all fifteen melodic channels around percussion', () => {
    const doc = score([{ notes: {} }])
    const template = doc.tracks[0]!
    doc.tracks = Array.from({ length: 15 }, (_, i) => ({ ...template, id: `p${i}` }))
    const channels = readWire(exportMidi(doc).bytes)
      .tracks.slice(1)
      .map((t) => t.find((e) => (e.status & 0xf0) === 0xc0)!.status & 15)
    expect(channels).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15])
  })

  it('music MIDI plays tremolos, ornaments, accents and pizzicato', () => {
    const doc = score([
      {
        notes: {
          p: [
            n(60, 4, { trem: { marks: 1 }, tech: 'pizz' }),
            n(64, 4, { orn: { type: 'mordent', lower: 62 } }),
            n(67, 4, { dyn: 'p' }),
            n(69, 4, { dyn: 'sf', tech: 'arco' }),
          ],
        },
      },
    ])
    doc.tracks[0]!.instrument = { preset: 'violin', params: defaultParams('violin') }
    const wire = readWire(exportMidi(doc).bytes)
    const ons = wire.tracks[1]!.filter((e) => (e.status & 0xf0) === 0x90).map((e) => [
      e.at,
      e.data[0],
      e.data[1],
    ])
    // two repeated eighths, a mordent of 32nds, then p and the sf peak
    expect(ons).toEqual([
      [0, 60, 127],
      [240, 60, 127],
      [480, 64, 127],
      [540, 62, 127],
      [600, 64, 127],
      [960, 67, 51],
      [1440, 69, 108],
    ])
    const programs = wire.tracks[1]!.filter((e) => (e.status & 0xf0) === 0xc0).map((e) => [
      e.at,
      e.data[0],
    ])
    // the violin's program, pizzicato strings for the first beat, then the violin again
    expect(programs).toEqual([
      [0, 40],
      [0, 45],
      [1440, 40],
    ])
  })
})
