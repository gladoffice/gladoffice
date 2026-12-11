// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  MusicFileError,
  newScore,
  parseMusicFile,
  readMusicText,
  writeMusicText,
  type MusicDoc,
  type NoteEvent,
} from '../src'
import { readEvents, readPattern, writeEvents, writePattern } from '../src/file-text'
import { diatonicStep, ornamentNeighbor, parseKey } from '../src/theory'
import { sample } from './helpers'

/** A score of one notes track and one drum track, its first bar holding `events`. */
function score(events: NoteEvent[] = [], bar: Partial<MusicDoc['sections'][0]['bars'][0]> = {}) {
  const doc = newScore('Text')
  const melody = doc.tracks.find((t) => t.kind === 'notes')!.id
  doc.sections[0]!.bars[0] = { ...doc.sections[0]!.bars[0]!, ...bar }
  if (events.length) doc.sections[0]!.bars[0]!.notes[melody] = events
  return { doc, melody }
}

const roundTrip = (doc: MusicDoc) => {
  const text = writeMusicText(doc)
  expect(parseMusicFile(text)).toEqual(doc)
  expect(writeMusicText(parseMusicFile(text))).toBe(text)
  return text
}

/**
 * The tiny song of the spec's envelope example (format-ops.md, The envelope): a notes
 * track and a drum track, two bars, and `extensions` on the envelope, a track and a section.
 */
function envelopeSong(): MusicDoc {
  const q = (pitch: number, more: Partial<NoteEvent> = {}): NoteEvent => ({
    pitch,
    dur: { base: 4 },
    ...more,
  })
  return {
    format: 'gladmusic',
    schema: 2,
    meta: { title: 'Ode', authors: [{ name: 'L. van Beethoven', role: 'composer' }] },
    global: { bpm: 112, key: 'D major', timeSig: [4, 4] },
    seed: 7,
    sections: [
      {
        id: 'a',
        name: 'Theme',
        bars: [
          {
            chords: [
              { beat: 1, symbol: 'D' },
              { beat: 3, symbol: 'A' },
            ],
            notes: { melody: [q(66, { dyn: 'mf', slur: { start: [1] } }), q(66), q(67), q(69)] },
          },
          {
            chords: [
              { beat: 1, symbol: 'D' },
              { beat: 3, symbol: 'A' },
            ],
            notes: {
              melody: [
                q(69),
                q(67),
                q(66),
                q(64, { slur: { end: [1] } }),
                { pitch: 62, dur: { base: 2 }, voice: 2 },
                { pitch: 61, dur: { base: 2 }, voice: 2 },
              ],
            },
            patterns: { kick: null },
            repeatEnd: 2,
          },
        ],
        extensions: { 'com.example.notes': { rehearsed: true } },
      },
    ],
    form: ['a', 'a'],
    tracks: [
      {
        id: 'melody',
        name: 'Violin',
        kind: 'notes',
        instrument: { preset: 'violin', params: {} },
        mix: { gainDb: 0, pan: 0, reverbSend: 0.2, mute: false, solo: false },
        extensions: { 'com.example.notes': { colour: '#c04040' } },
      },
      {
        id: 'kick',
        name: 'Kick',
        kind: 'auto',
        role: 'drums',
        pattern: { role: 'drums', steps: [0.9, 0, 0, 0, 0.7, 0, 0, 0, 0.9, 0, 0, 0, 0.7, 0, 0, 0] },
        instrument: { preset: 'kick', params: {} },
        mix: { gainDb: -3, pan: 0, reverbSend: 0, mute: false, solo: false },
      },
    ],
    master: {
      reverb: { decay: 1.8, preDelayMs: 20, damping: 0.5, wet: 0.18 },
      driveDb: 1.6,
      gainDb: 0,
      limiter: true,
    },
    extensions: { 'com.example.notes': { revision: 3 } },
  }
}

describe('gladmusic compact text', () => {
  it("the compact format writes the spec's example and reads it back", () => {
    const { doc, melody } = score([
      { pitch: 66, dur: { base: 4 }, dyn: 'mf', slur: { start: [1] } },
      { pitch: 66, dur: { base: 4 } },
      { pitch: 67, dur: { base: 4 } },
      { pitch: 69, dur: { base: 4 } },
    ])
    doc.global.key = 'D major'
    doc.sections[0]!.bars[0]!.chords = [
      { beat: 1, symbol: 'D' },
      { beat: 3, symbol: 'A' },
    ]
    const text = roundTrip(doc)
    expect(text).toContain(
      `"bars": [\n        {\n          "${melody}": "F#4/4;mf;(1 F#4/4 G4/4 A4/4",\n          "bar": "D A@3"\n        },`,
    )
    expect(text.endsWith('}\n')).toBe(true)
    // the sample score too
    roundTrip(sample())
  })

  it("the spec's envelope example is exactly what the writer writes", () => {
    const spec = readFileSync(
      join(import.meta.dirname, '..', '..', '..', 'docs', 'spec', 'music', 'format-ops.md'),
      'utf8',
    )
    const example = /### The envelope[\s\S]*?```json\n([\s\S]*?)```/.exec(spec)![1]!
    expect(writeMusicText(envelopeSong())).toBe(example)
    expect(parseMusicFile(example)).toEqual(envelopeSong())
  })

  it('every event field round-trips through an event string', () => {
    const events: NoteEvent[] = [
      {
        pitch: 60,
        chord: [64, 67],
        dur: { base: 2, dots: 1 },
        tie: [64],
        vel: 0.787402,
        tuplet: { n: 3, m: 2, unit: 8 },
        art: ['staccato', 'accent', 'tenuto', 'fermata', 'staccatissimo', 'marcato'],
        dyn: 'sfpp',
        hairpin: 'cresc',
        pedal: 'change',
        slur: { start: [2, 3], end: [1] },
        hairpinText: { text: 'molto cresc.', dashes: true },
        trem: { marks: 3, pair: true, unmeasured: true },
        orn: { type: 'invertedTurn', upper: 62, lower: 59, accUpper: -1, accLower: 0 },
        tech: 'pizz',
        ottava: '15mb',
        words: ['dolce', 'Allegro, ma non troppo'],
        rehearsal: 'A 1',
        arp: 'down',
        chordVel: [0.5, 0.25],
        pedalAt: [
          { at: 48, pedal: 'up' },
          { at: 96, pedal: 'down' },
        ],
        lyric: [
          { text: 'Twin', version: 'en', syllabic: 'begin' },
          { text: 'kle', version: 'en', verse: 2, syllabic: 'middle', extend: true },
          { text: '-odd_', version: 'en', verse: 3, syllabic: 'end' },
          { text: 'star', version: 'de-2', verse: 4 },
        ],
      },
      { pitch: 62, dur: { base: 16, dots: 2 }, tie: true, voice: 2, grace: 'appoggiatura' },
      { pitch: null, dur: { base: 64 }, voice: 8 },
      {
        pitch: 64,
        chord: [67],
        dur: { base: 1 },
        blend: true,
        orn: { type: 'trill', upper: 65, line: true },
      },
    ]
    const line = writeEvents(events, 'C major')
    expect(readEvents(line)).toEqual([events[0], events[3], events[1], events[2]])
    expect(line).toMatch(/^C4\+E4\+G4\/2\.~E4@0\.787402;3:2\/8;staccato;accent;/)
    expect(line).toContain(';1);(2;(3;')
    expect(line).toContain(
      ';lyric[en]=Twin-;lyric[en]2=-kle-_;lyric[en]3=-{-odd_};lyric[de-2]4=star',
    )
    expect(line).toContain(' v2: D4/16..~;appoggiatura v8: r/64')
    expect(readEvents('')).toEqual([])
  })

  it('bar strings round-trip every bar mark and braced chord symbols', () => {
    const { doc } = score([], {
      key: 'B minor',
      timeSig: [3, 4],
      partial: 96,
      tempo: 72.5,
      ramp: { bpm: 60, bars: 2 },
      tempoAt: [
        { at: 24, bpm: 70 },
        { at: 48, bpm: 68 },
      ],
      segno: true,
      coda: true,
      repeatStart: true,
      ending: [1, 2],
      chords: [
        { beat: 1, symbol: 'Bm' },
        { beat: 2, symbol: 'coda' },
        { beat: 3, symbol: 'N.C. x' },
        { beat: 3, symbol: 'A@b' },
      ],
      repeatEnd: 3,
      fine: true,
      toCoda: true,
      jump: 'ds',
    })
    const text = writeMusicText(doc)
    expect(text).toContain(
      '"key={B minor} timeSig=3/4 partial=96 tempo=72.5 ramp=60:2 tempoAt=24:70,48:68 segno coda repeatStart ending=1,2 Bm {coda}@2 {N.C. x}@3 {A@b}@3 repeatEnd=3 fine toCoda jump=ds"',
    )
    expect(readMusicText(text)).toEqual(doc)
  })

  it('pattern strings round-trip every role and silent', () => {
    const patterns = [
      null,
      { role: 'pad', low: 48 },
      { role: 'arp', low: 55, rootLow: 43, order: [0, 1, 2, 1], rate: 8, velocities: [0.8, 0.6] },
      { role: 'bass', low: 36, hits: [{ beat: 0, dur: 1.5, interval: -5 }] },
      { role: 'bass', low: 36, hits: [] },
      { role: 'drums', steps: [0.9, 0, 0.4, 0] },
      { role: 'drums', steps: [1], pitch: 42 },
    ] as const
    for (const p of patterns) expect(readPattern(writePattern(p as never))).toEqual(p)
    expect(writePattern(patterns[2] as never)).toBe(
      'arp low=55 rootLow=43 order=0,1,2,1 rate=8 velocities=0.8,0.6',
    )
    const doc = sample()
    const drum = doc.tracks.find((t) => t.role === 'drums')!.id
    doc.sections[1]!.bars[1]!.patterns = { [drum]: null }
    doc.sections[1]!.patterns = { [drum]: { role: 'drums', steps: [1, 0, 0, 0] } }
    const text = roundTrip(doc)
    expect(text).toContain(`"${drum}": "silent",\n          "bar": `)
    expect(text).toContain(`"patterns": {"${drum}": "drums steps=1,0,0,0"},\n      "bars": [`)
  })

  it('text with spaces, braces and backslashes is braced and escaped', () => {
    const words = ['a b', 'x}y', 'back\\slash', 'semi;colon', 'eq=1', 'at@', '{open']
    const line = writeEvents([{ pitch: 60, dur: { base: 4 }, words }], 'C major')
    expect(line).toBe(
      'C4/4;words={a b};words={x\\}y};words={back\\\\slash};words={semi;colon};words={eq=1};words={at@};words={{open}',
    )
    expect(readEvents(line)[0]!.words).toEqual(words)
  })

  it('a grammar error names the bar string and the token', () => {
    const text = writeMusicText(sample())
    const broken = text.replace('"D5/4', '"D5/3')
    expect(() => parseMusicFile(broken)).toThrow(MusicFileError)
    expect(() => parseMusicFile(broken)).toThrow(
      /sections\[\d+\]\.bars\[\d+\]\.\w+: "3" is not a duration/,
    )
    expect(() => parseMusicFile(text.replace('"D5/4', '"H5/4'))).toThrow(/"H5" is not a pitch/)
    expect(() => parseMusicFile(text.replace('"D5/4', '"D5/4;wobble'))).toThrow(
      /"wobble" is not a mark/,
    )
  })

  it('numbers are JSON numbers and other number text is refused', () => {
    expect(readEvents('C4/4@0.5')[0]!.vel).toBe(0.5)
    expect(readEvents('C4/4@1e-1')[0]!.vel).toBe(0.1)
    expect(readPattern('pad low=48')).toEqual({ role: 'pad', low: 48 })
    for (const bad of ['0x1', '.5', '1.', '+1', '01', '1_0', 'Infinity', '1e+', '0b1', '1e'])
      expect(() => readEvents(`C4/4@${bad}`), bad).toThrow(/is not a number/)
    expect(() => readPattern('pad low=0x30')).toThrow(/is not a number/)
    expect(() => readPattern('arp low=55 rootLow=43 order=0,01 rate=8 velocities=1')).toThrow(
      /is not a number/,
    )
    const text = writeMusicText(score([], { tempo: 96, repeatEnd: 2 }).doc)
    expect(() => parseMusicFile(text.replace('tempo=96', 'tempo=0x60'))).toThrow(
      /"0x60" is not a number/,
    )
    // whole numbers too: no leading zeros or sign
    expect(() => parseMusicFile(text.replace('repeatEnd=2', 'repeatEnd=02'))).toThrow(/number/)
    expect(() => readEvents('C4/4;trem=03')).toThrow(/whole number/)
    expect(() => readEvents('C4/04')).toThrow(/duration/)
    expect(() => readEvents('C4/4;03:2/8')).toThrow(/mark/)
  })

  it('a lyric of verse 1 is lyric[en]=, and lyric[en]1= and lyric= are refused', () => {
    expect(readEvents('C4/4;lyric[en]=la;lyric[en]2=lo')[0]!.lyric).toEqual([
      { text: 'la', version: 'en' },
      { text: 'lo', version: 'en', verse: 2 },
    ])
    expect(() => readEvents('C4/4;lyric[en]1=la')).toThrow(/"lyric\[en\]1" is not a mark/)
    expect(() => readEvents('C4/4;lyric[en]02=la')).toThrow(/"lyric\[en\]02" is not a mark/)
    expect(() => readEvents('C4/4;lyric=la')).toThrow(/"lyric" is not a mark/)
    expect(() => readEvents('C4/4;lyric2=la')).toThrow(/"lyric2" is not a mark/)
    expect(() => readEvents('C4/4;lyric[a b]=la')).toThrow(/is not a mark/)
  })

  it('a tie on a rest is refused', () => {
    const { doc, melody } = score([{ pitch: 60, dur: { base: 1 } }])
    const text = writeMusicText(doc)
    expect(() => parseMusicFile(text.replace('"C4/1"', '"r/1~"'))).toThrow(
      new RegExp(
        `sections\\[0\\]\\.bars\\[0\\]\\.notes\\.${melody}\\[0\\]\\.tie: a rest is not tied`,
      ),
    )
  })

  it("pitches are spelled in the bar's key and any spelling reads", () => {
    expect(writeEvents([{ pitch: 70, dur: { base: 4 } }], 'F major')).toBe('Bb4/4')
    expect(writeEvents([{ pitch: 70, dur: { base: 4 } }], 'E major')).toBe('A#4/4')
    expect(writeEvents([{ pitch: 0, dur: { base: 4 } }], 'C major')).toBe('C-1/4')
    for (const name of ['B#3', 'C4', 'Dbb4']) expect(readEvents(`${name}/4`)[0]!.pitch).toBe(60)
    expect(readEvents('Cb5/4')[0]!.pitch).toBe(71)
    // a key change inside a section respells the bars after it
    const { doc, melody } = score([{ pitch: 70, dur: { base: 1 } }], { key: 'F major' })
    expect(writeMusicText(doc)).toContain(`"${melody}": "Bb4/1",`)
  })

  it('a minor key spells its raised sixth and seventh with the scale letter raised', () => {
    const name = (pitch: number, key: string) => writeEvents([{ pitch, dur: { base: 4 } }], key)
    expect(name(73, 'D minor')).toBe('C#5/4')
    expect(name(71, 'D minor')).toBe('B4/4')
    expect(name(66, 'G minor')).toBe('F#4/4')
    expect(name(64, 'G minor')).toBe('E4/4')
    expect(name(67, 'G# minor')).toBe('F##4/4')
    expect(name(65, 'G# minor')).toBe('E#4/4')
    expect(name(68, 'A minor')).toBe('G#4/4')
    // the other notes of a flat minor key keep the flat side
    expect(name(63, 'D minor')).toBe('Eb4/4')
    expect(name(68, 'G minor')).toBe('Ab4/4')
    // a diatonic step keeps the raised note's offset; an ornament's auxiliary is its letter's
    const dMinor = parseKey('D minor')!
    expect(diatonicStep(73, 1, dMinor)).toBe(75) // C#5 up a step: D#5
    expect(diatonicStep(73, -1, dMinor)).toBe(71) // down: B4 (B♭ raised)
    // two steps tell the spellings apart: from C#5 it is E#5, from the old Db5 it was Fb5
    expect(diatonicStep(73, 2, dMinor)).toBe(77)
    expect(ornamentNeighbor(73, 1, dMinor)).toBe(74) // a trill on C#5 goes to D5
    expect(ornamentNeighbor(73, -1, dMinor)).toBe(70) // a mordent to B♭4
    // setBarNotes reads C#5 and keeps it C#5
    const { doc, melody } = score(readEvents('D5/4 C#5/4 D5/4 E5/4'), { key: 'D minor' })
    expect(writeMusicText(doc)).toContain(`"${melody}": "D5/4 C#5/4 D5/4 E5/4",`)
  })

  it('a JSON score of the old layout is refused', () => {
    const old = { ...newScore(), schema: 1 }
    expect(() => parseMusicFile(JSON.stringify(old))).toThrow(/schema is not 2/)
    expect(() => parseMusicFile(JSON.stringify({ ...newScore() }))).toThrow(
      /sections\[0\]\.bars\[0\]\.chords: "chords" is not a track/,
    )
  })
})
