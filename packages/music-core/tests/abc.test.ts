// SPDX-License-Identifier: Apache-2.0
/**
 * ABC 2.1 import and export (docs/spec/music.md, Interchange › ABC). No public-domain or
 * CC0 collection of ABC transcriptions was found, so every tune here is a small
 * hand-written fixture.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { abcTunes, exportAbc, importAbc } from '../src/interchange/abc'
import { parseAbcKey, parseAbcMeter, parseAbcTempo } from '../src/interchange/abc-keys'
import { exportMusicXml, importMusicXml } from '../src/interchange/musicxml'
import { materialize } from '../src/interchange/musicxml-export'
import { parseMusicFile } from '../src/file'
import {
  barEvents,
  DRUM_PRESETS,
  newScore,
  sectionContexts,
  type Bar,
  type MusicDoc,
  type NoteEvent,
} from '../src/model'
import { drumKeyForPreset } from '../src/interchange/gm'

const tune = (body: string, header = 'M:4/4\nL:1/8\nK:C') => `X:1\nT:Test\n${header}\n${body}\n`
const bars = (doc: MusicDoc, section = 0) => doc.sections[section]!.bars
const track = (doc: MusicDoc, bar: number, id = 'melody', section = 0) =>
  bars(doc, section)[bar]!.notes[id]!
const pitches = (events: NoteEvent[]) => events.map((e) => e.pitch)
const whats = (report: { what: string }[]) => report.map((r) => r.what)

/** Every written event of every track, bar by bar: what must survive a round trip. */
const notesOf = (doc: MusicDoc) =>
  doc.form.flatMap((id) => {
    const s = doc.sections.find((x) => x.id === id)!
    const contexts = sectionContexts(doc, s)
    return s.bars.map((b, i) =>
      doc.tracks.map((t) =>
        barEvents(doc, b, t.id, contexts[i]!.ticks).map((e) => [
          e.pitch,
          e.chord,
          e.dur,
          e.tie === undefined
            ? undefined
            : e.tie === true || e.tie.length === 1 + (e.chord?.length ?? 0)
              ? true
              : e.tie,
          e.voice,
          e.tuplet,
          e.grace,
        ]),
      ),
    )
  })

describe('music ABC clefs (owner decision #5)', () => {
  it("ABC writes and reads a voice's clef", () => {
    // read: V: clef=alto (kept), a bare word, K: for a one-voice tune; quoted names are names
    const read = importAbc(
      'X:1\nT:Clefs\nM:4/4\nL:1/4\nV:1 name="Bass voice" clef=alto\nV:2 tenor\nK:C\nV:1\nc d e f|\nV:2\nA, B, c d|\n',
    ).doc
    expect(read.tracks.map((t) => [t.name, t.clef])).toEqual([
      ['Bass voice', 'alto'],
      ['Voice 2', 'tenor'],
    ])
    const one = importAbc('X:1\nT:Low\nM:4/4\nL:1/4\nK:C clef=bass\nc d e f|\n').doc
    expect(one.tracks[0]!.clef).toBe('bass')
    // a bass clef the notes give anyway is not stored
    const low = importAbc('X:1\nT:Low\nM:4/4\nL:1/4\nK:C bass\nC, D, E, F,|\n').doc
    expect(low.tracks[0]!.clef).toBeUndefined()
    // write: a set or chosen clef other than treble on the voice's V: line
    const doc = newScore('Clefs')
    doc.tracks = doc.tracks.filter((t) => t.kind === 'notes')
    doc.tracks[0]!.clef = 'tenor'
    const text = exportAbc(doc).text
    expect(text).toMatch(/^V:melody name="[^"]*" clef=tenor$/m)
    expect(importAbc(text).doc.tracks[0]!.clef).toBe('tenor')
  })
})

describe('music ABC import', () => {
  it('bounds the expanded ABC play order and skips an invalid meter', () => {
    const body = 'P:A\nC |'
    expect(() => importAbc(tune(body, 'P:(AA)129\nK:C'))).toThrow(/256.*split/i)
    expect(importAbc(tune(body, 'P:A256\nK:C')).doc.form).toHaveLength(256)
    expect(whats(importAbc(tune('C |', 'M:4/0\nK:C')).report)).toContain('meter M:4/0')
  })

  it('music ABC refuses more than 200,000 notes before notating them', () => {
    // 202,000 notes in 2,000 bars (400 KB): about 1.2 KB of memory each once notated
    const tune = `X:1\nT:t\nL:1/32\nK:C\n${`${'C'.repeat(101)} | `.repeat(2000)}\n`
    const started = process.cpuUsage()
    expect(() => importAbc(tune)).toThrow(/more than 200,000 notes.*split/i)
    const used = process.cpuUsage(started)
    expect((used.user + used.system) / 1000).toBeLessThan(3000)
    // 200,000 one-note bars: refused at the bar limit as it reads, not after notating them
    const bars = process.cpuUsage()
    expect(() => importAbc(`X:1\nK:C\n${'|: C :|'.repeat(200000)}\n`)).toThrow(
      /more than 4,096 bars.*split/i,
    )
    const spent = process.cpuUsage(bars)
    expect((spent.user + spent.system) / 1000).toBeLessThan(2000)
    // one bar fewer than the bar limit still reads
    expect(importAbc(`X:1\nK:C\n${'C | '.repeat(100)}\n`).doc.sections[0]!.bars).toHaveLength(100)
  })

  it('music ABC reads header fields, keys with modes and explicit accidentals', () => {
    expect(parseAbcKey('D')!.key).toBe('D major')
    expect(parseAbcKey('Bm')!.key).toBe('B minor')
    expect(parseAbcKey('A minor')!.key).toBe('A minor')
    expect(parseAbcKey('F#m')!.alts).toEqual([1, 0, 0, 1, 1, 0, 0])
    // modes keep their signature: A dorian has G major's
    const dorian = parseAbcKey('Ador')!
    expect(dorian.key).toBe('E minor')
    expect(dorian.alts).toEqual([0, 0, 0, 1, 0, 0, 0])
    expect(dorian.notes).toEqual(['A dorian mode written as E minor'])
    expect(parseAbcKey('G Mixolydian')!.key).toBe('C major')
    expect(parseAbcKey('Bb lyd')!.alts).toEqual([0, 0, 0, 0, 0, 0, -1])
    expect(parseAbcKey('D =c')!.alts).toEqual([0, 0, 0, 1, 0, 0, 0])
    expect(parseAbcKey('D exp ^f')!.alts).toEqual([0, 0, 0, 1, 0, 0, 0])
    expect(parseAbcKey('none')!.alts).toEqual([0, 0, 0, 0, 0, 0, 0])
    expect(parseAbcKey('Hp')!.key).toBe('D major')
    expect(parseAbcKey('clef=bass')).toBeUndefined()
    expect(parseAbcMeter('C')!.timeSig).toEqual([4, 4])
    expect(parseAbcMeter('C|')!.timeSig).toEqual([2, 2])
    expect(parseAbcMeter('none')).toEqual({})
    expect(parseAbcMeter('2+3+2/8')).toEqual({
      timeSig: [7, 8],
      note: 'additive meter 2+3+2/8 written as 7/8',
    })
    expect(parseAbcMeter('6/16')!.timeSig).toEqual([3, 8])
    expect(parseAbcTempo('1/4=120', 1 / 8)).toEqual({ bpm: 120 })
    expect(parseAbcTempo('3/8=60', 1 / 8)).toEqual({ bpm: 90 })
    expect(parseAbcTempo('"Allegro" 1/4=132', 1 / 8)).toEqual({ bpm: 132, text: 'Allegro' })
    expect(parseAbcTempo('1/8 3/8=40', 1 / 8)).toEqual({ bpm: 80 })
    expect(parseAbcTempo('120', 1 / 8)).toEqual({ bpm: 60 })

    const { doc, report } = importAbc(
      'X:7\nT:The Tune\nT:Second title\nC:Trad.\nO:Ireland\nR:reel\nM:6/8\nQ:"Lively" 3/8=100\nK:Ador\nABc d2e|\n',
    )
    expect(doc.meta).toEqual({ title: 'The Tune', authors: [{ name: 'Trad.', role: 'composer' }] })
    expect(doc.global).toEqual({ bpm: 150, key: 'E minor', timeSig: [6, 8] })
    // 6/8 has 1/8 units; F is F# in A dorian? No: A dorian has F#
    expect(pitches(track(doc, 0))).toEqual([69, 71, 72, 74, 76])
    expect(track(doc, 0)[0]!.words).toEqual(['Lively'])
    expect(whats(report)).toEqual(
      expect.arrayContaining([
        'subtitle (T:)',
        'information field O: (origin)',
        'information field R: (rhythm)',
        'A dorian mode written as E minor',
      ]),
    )
    // the default unit is 1/16 below 3/4
    const short = importAbc(tune('C D E F G A B c|', 'M:2/4\nK:C')).doc
    expect(track(short, 0).map((e) => e.dur.base)).toEqual([16, 16, 16, 16, 16, 16, 16, 16])
    // key signature and its accidentals
    const keyed = importAbc(tune('F c f B|', 'M:4/4\nL:1/4\nK:Bb')).doc
    expect(pitches(track(keyed, 0))).toEqual([65, 72, 77, 70])
    const explicit = importAbc(tune('F c|', 'M:2/4\nL:1/4\nK:D =c'))
    expect(pitches(track(explicit.doc, 0))).toEqual([66, 72])
    expect(whats(explicit.report)).toContain(
      'key signature with explicit accidentals written as D major',
    )
  })

  it('music ABC reads lengths, broken rhythm, rests, ties, slurs and chords', () => {
    const { doc, report } = importAbc(
      tune('C2 D/E/ F// F// F// F// G3/2 A/ B>c|d<e z4 x C,,|' + "c'2 ^c-c _B,2 =B,2|"),
    )
    const durs = track(doc, 0).map((e) => [e.pitch, e.dur])
    expect(durs).toEqual([
      [60, { base: 4 }],
      [62, { base: 16 }],
      [64, { base: 16 }],
      [65, { base: 32 }],
      [65, { base: 32 }],
      [65, { base: 32 }],
      [65, { base: 32 }],
      [67, { base: 8, dots: 1 }],
      [69, { base: 16 }],
      [71, { base: 8, dots: 1 }],
      [72, { base: 16 }],
    ])
    expect(track(doc, 1).map((e) => [e.pitch, e.dur])).toEqual([
      [74, { base: 16 }],
      [76, { base: 8, dots: 1 }],
      [null, { base: 2 }],
      [null, { base: 8 }],
      [36, { base: 8 }],
    ])
    expect(pitches(track(doc, 2))).toEqual([84, 73, 73, 58, 59])
    expect(track(doc, 2)[1]!.tie).toBe(true)
    expect(report).toEqual([])
    // an accidental holds for its letter and octave to the bar's end; a tie carries it on
    const held = importAbc(tune('^F2 F2 f2 F2-|F2 F6|')).doc
    expect(pitches(track(held, 0))).toEqual([66, 66, 77, 66])
    expect(pitches(track(held, 1))).toEqual([66, 65])
    // and on through every bar the tie goes on
    const still = importAbc(tune('^F8-|F8-|F8|')).doc
    expect([0, 1, 2].map((b) => track(still, b)[0]!.pitch)).toEqual([66, 66, 66])
    // lengths that are no single value become tied notes
    const long = importAbc(tune('C5 z3|')).doc
    expect(track(long, 0)).toEqual([
      { pitch: 60, dur: { base: 2 }, tie: true },
      { pitch: 60, dur: { base: 8 } },
      { pitch: null, dur: { base: 4, dots: 1 } },
    ])
    // chords: lowest first, the first note's length, partial and full ties
    const chords = importAbc(tune('[GEc]2 [C-E]2 [CE]4-|[CE]8|')).doc
    expect(track(chords, 0)).toEqual([
      { pitch: 64, chord: [67, 72], dur: { base: 4 } },
      { pitch: 60, chord: [64], dur: { base: 4 }, tie: [60] },
      { pitch: 60, chord: [64], dur: { base: 2 }, tie: true },
    ])
    // slurs nest
    const slurs = importAbc(tune('((AB) c) .(de) z2|')).doc
    expect(track(slurs, 0).map((e) => e.slur)).toEqual([
      { start: [1, 2] },
      { end: [2] },
      { end: [1] },
      { start: [1] },
      { end: [1] },
      undefined,
    ])
    // grace notes: {/…} acciaccatura, {…} appoggiatura
    const graces = importAbc(tune('{/g}A2 {ga}B2 {[ce]}c4|')).doc
    expect(track(graces, 0).filter((e) => e.grace)).toEqual([
      { pitch: 79, dur: { base: 8 }, grace: 'acciaccatura' },
      { pitch: 79, dur: { base: 8 }, grace: 'appoggiatura' },
      { pitch: 81, dur: { base: 8 }, grace: 'appoggiatura' },
      { pitch: 72, chord: [76], dur: { base: 8 }, grace: 'appoggiatura' },
    ])
  })

  it('music ABC keeps every note of a tuplet of up to 64', () => {
    // Liszt's Hungarian Rhapsody No. 2, bar 65: 59 thirty-seconds in the time of 16
    const run = importAbc(tune(`(59:16:59${'A'.repeat(59)} z16|`, 'M:4/4\nL:1/32\nK:C'))
    const events = track(run.doc, 0)
    expect(events[0]).toMatchObject({ tuplet: { n: 59, m: 16, unit: 32 } })
    expect(events.filter((e) => e.pitch === 69)).toHaveLength(59)
    expect(run.report).toEqual([])
  })

  it('music ABC reads triplets and general tuplets and flattens the rest', () => {
    const { doc, report } = importAbc(tune('(3ABc (3:2:2d2e (5abcde z2|'))
    const events = track(doc, 0)
    expect(events[0]).toMatchObject({
      pitch: 69,
      dur: { base: 8 },
      tuplet: { n: 3, m: 2, unit: 8 },
    })
    // p notes in the time of q over r notes: a quarter and an eighth as a triplet
    expect(events[3]).toMatchObject({
      pitch: 74,
      dur: { base: 4 },
      tuplet: { n: 3, m: 2, unit: 8 },
    })
    expect(events[4]!.tuplet).toBeUndefined()
    // (5 in simple time: five in the time of two (ABC 2.1 §4.13)
    expect(events[5]).toMatchObject({ pitch: 81, tuplet: { n: 5, m: 2, unit: 8 } })
    expect(events[10]).toEqual({ pitch: null, dur: { base: 4 } })
    expect(report).toEqual([])
    // (2 in 6/8: two notes in the time of three
    const duplet = importAbc(tune('(2AB c3|', 'M:6/8\nL:1/8\nK:C')).doc
    expect(track(duplet, 0)[0]).toMatchObject({ tuplet: { n: 2, m: 3, unit: 8 } })
    // a group cut by the bar line plays at its exact times, without a tuplet
    const cut = importAbc(tune('z6 (3AB|c z6 z|', 'M:4/4\nL:1/8\nK:C'))
    expect(whats(cut.report)).toContain(
      'unsupported or incomplete tuplet flattened to notation grid',
    )
    expect(track(cut.doc, 0).some((e) => e.tuplet)).toBe(false)
  })

  it('music ABC maps chord symbols, annotations and decorations', () => {
    const { doc, report } = importAbc(
      tune(
        '"Am"A2 "^dolce"B "D/F#"c "G7"d4|' +
          '!p!.A !accent!B !tenuto!c !fermata!d !wedge!e !marcato!f HTg Mf|' +
          '!<(!A !<)!B !>(!c !>)!d "^pizz."e "_arco"f !ped!g !ped-up!a|' +
          'Pa !turn!b !invertedturn!c !arpeggio![ce] !sfz!d !1!e ~f !open!g|',
      ),
    )
    // c starts half-way through beat 2: its chord moves to beat 3, where G7 also is
    expect(bars(doc)[0]!.chords).toEqual([
      { beat: 1, symbol: 'Am' },
      { beat: 3, symbol: 'D/F#' },
    ])
    expect(whats(report)).toEqual(
      expect.arrayContaining([
        'chord symbol D/F# moved to the nearest whole beat',
        'chord symbol G7 at a beat that has D/F#',
      ]),
    )
    expect(track(doc, 0)[1]!.words).toEqual(['dolce'])
    const marks = track(doc, 1)
    expect(marks.map((e) => [e.dyn, e.art])).toEqual([
      ['p', ['staccato']],
      [undefined, ['accent']],
      [undefined, ['tenuto']],
      [undefined, ['fermata']],
      [undefined, ['staccatissimo']],
      [undefined, ['marcato']],
      [undefined, ['fermata']],
      [undefined, undefined],
    ])
    expect(marks[6]!.orn).toEqual({ type: 'trill', upper: 81 })
    expect(marks[7]!.orn).toEqual({ type: 'mordent', lower: 76 })
    const lines = track(doc, 2)
    expect(lines.map((e) => e.hairpin)).toEqual([
      'cresc',
      'end',
      'dim',
      'end',
      undefined,
      undefined,
      undefined,
      undefined,
    ])
    expect(lines.map((e) => e.tech)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      'pizz',
      'arco',
      undefined,
      undefined,
    ])
    expect(lines.map((e) => e.pedal)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'down',
      'up',
    ])
    const more = track(doc, 3)
    expect(more[0]!.orn).toEqual({ type: 'invertedMordent', upper: 83 })
    expect(more[1]!.orn).toMatchObject({ type: 'turn' })
    expect(more[2]!.orn).toMatchObject({ type: 'invertedTurn' })
    expect(more[3]!.arp).toBe('up')
    expect(more[4]!.dyn).toBe('sfz')
    expect(whats(report)).toEqual(
      expect.arrayContaining(['fingering', 'roll', 'decoration !open!']),
    )
  })

  it('music ABC reads repeats, endings, inline fields and partial bars', () => {
    const { doc, report } = importAbc(
      tune(
        'G2|:c4 d4|[1 e8:|[2 f8||[K:G]f8|[M:3/4]f6::g6:: a6::|b6|]',
        'M:4/4\nL:1/8\nQ:1/4=90\nK:C',
      ),
    )
    const b = bars(doc)
    expect(b[0]!.partial).toBe(48)
    expect(b[1]).toMatchObject({ repeatStart: true })
    expect(b[2]).toMatchObject({ ending: [1], repeatEnd: 2 })
    expect(b[3]).toMatchObject({ ending: [2] })
    expect(b[4]!.ending).toBeUndefined()
    expect(b[4]!.key).toBe('G major')
    expect(pitches(track(doc, 4))).toEqual([78])
    expect(b[5]).toMatchObject({ timeSig: [3, 4], repeatEnd: 2 })
    expect(b[6]).toMatchObject({ repeatStart: true, repeatEnd: 2 })
    // "::|": one more colon, one more pass
    expect(b[7]).toMatchObject({ repeatStart: true, repeatEnd: 3 })
    expect(b[8]!.repeatStart).toBeUndefined()
    expect(report).toEqual([])
    // more colons: more passes; endings with lists and ranges
    const passes = importAbc(tune('|:c8::|[1,3 d8:|2 e8|]')).doc
    expect(bars(passes)[0]!.repeatEnd).toBe(3)
    expect(bars(passes)[1]!.ending).toEqual([1, 3])
    expect(bars(passes)[2]!.ending).toEqual([2])
    // mid-bar changes: tempo at its tick, key moved to the next bar (reported)
    const mid = importAbc(tune('c4 [Q:1/4=60] c4|c4 [K:D] f4|f8|'))
    expect(bars(mid.doc)[0]!.tempoAt).toEqual([{ at: 96, bpm: 60 }])
    expect(pitches(track(mid.doc, 1))).toEqual([72, 78])
    expect(bars(mid.doc)[2]!.key).toBe('D major')
    expect(whats(mid.report)).toEqual(['key change mid-bar moved to the next bar'])
    // a bar longer than the meter keeps every note
    const over = importAbc(tune('c8 d2|c8|'))
    expect(bars(over.doc)[0]!.partial).toBe(240)
    expect(whats(over.report)).toEqual(['overfull measure lengthened to its notes'])
    // free meter: every bar its own length
    const free = importAbc(tune('c2 d2 e2|f3|', 'M:none\nL:1/8\nK:C')).doc
    expect(bars(free).map((x) => x.partial)).toEqual([144, 72])
    // multi-measure rests and navigation
    const nav = importAbc(tune('!segno!c8|Z2|d8 !D.S.!|!fine!e8|]')).doc
    expect(bars(nav).length).toBe(5)
    expect(bars(nav)[0]!.segno).toBe(true)
    expect(track(nav, 1)).toEqual([{ pitch: null, dur: { base: 1 } }])
    expect(bars(nav)[3]!.jump).toBe('ds')
    expect(bars(nav)[4]!.fine).toBe(true)
  })

  it('music ABC reads voices, overlays, instruments and parts', () => {
    const text = [
      'X:1',
      'T:Two parts',
      'M:4/4',
      'L:1/4',
      'P:A2B',
      'V:T1 name="Tenor" clef=treble',
      'V:B1 name="Bass" clef=bass',
      '%%MIDI program 73',
      'K:G',
      'P:A',
      'T:Verse',
      'V:T1',
      '%%MIDI program 40',
      'B c d e & G A B c|',
      'V:B1',
      'G,, D, G, B,|',
      'P:B',
      '[V:T1] [K:D] f4|',
      '[V:B1] z4|',
      'V:D1',
      '%%MIDI channel 10',
      'z4|_B,,4|',
    ].join('\n')
    const { doc, report } = importAbc(text, { defaultMix: false })
    expect(doc.tracks.map((t) => [t.id, t.name, t.instrument.preset])).toEqual([
      ['T1', 'Tenor', 'violin'],
      ['B1', 'Bass', 'flute'],
      ['D1', 'Voice D1', 'hiHat'],
    ])
    expect(doc.sections.map((s) => [s.id, s.name])).toEqual([
      ['a', 'Verse'],
      ['b', 'B'],
    ])
    expect(doc.form).toEqual(['a', 'a', 'b'])
    expect(track(doc, 0, 'T1')).toEqual([
      { pitch: 71, dur: { base: 4 } },
      { pitch: 72, dur: { base: 4 } },
      { pitch: 74, dur: { base: 4 } },
      { pitch: 76, dur: { base: 4 } },
      { pitch: 67, dur: { base: 4 }, voice: 2 },
      { pitch: 69, dur: { base: 4 }, voice: 2 },
      { pitch: 71, dur: { base: 4 }, voice: 2 },
      { pitch: 72, dur: { base: 4 }, voice: 2 },
    ])
    // the drum voice came after P:B: its bars are in part B
    expect(track(doc, 1, 'D1', 1)).toEqual([{ pitch: 46, spelled: ['Bb2'], dur: { base: 1 } }])
    expect(bars(doc, 1)[0]!.key).toBe('D major')
    expect(whats(report)).toContain('underfull voice padded with rests')
  })

  it('ABC keeps lyric languages and verses across versions', () => {
    const { doc } = importAbc(tune('C8|'))
    doc.lyrics = {
      default: 'original',
      versions: { translation: { lang: 'en' }, original: { lang: 'fr' } },
    }
    const words = [
      { version: 'translation', text: 'Yes' },
      { version: 'original', text: 'Oui' },
      { version: 'original', text: 'Si', verse: 2 },
    ]
    track(doc, 0)[0]!.lyric = words
    const { text } = exportAbc(doc)
    expect(text.match(/^%?w:.*/gm)).toEqual(['%w:Yes', 'w:Oui', 'w:Si'])
    const back = importAbc(text).doc
    expect(back.lyrics).toEqual(doc.lyrics)
    expect(track(back, 0)[0]!.lyric).toEqual(words)
  })

  it('music ABC aligns lyrics with verses, hyphens, holds and skips', () => {
    const { doc, report } = importAbc(
      tune(
        'C2 D2 E2- E2|F2 z2 G2 A2|B8|\nw:Hap-py birth day_ to * you\nw:Sec-ond verse~one | here\nw:a b c d e f g h',
      ),
    )
    // ABC's words are one version of an unknown language (format-ops.md, Lyric versions)
    expect(doc.lyrics).toEqual({ default: 'und', versions: { und: { lang: 'und' } } })
    const lyrics = (bar: number) =>
      track(doc, bar).map((e) =>
        e.lyric?.map(({ version, ...l }) => (version === 'und' ? l : { version, ...l })),
      )
    expect(lyrics(0)).toEqual([
      [
        { text: 'Hap', syllabic: 'begin' },
        { text: 'Sec', syllabic: 'begin', verse: 2 },
        { text: 'a', verse: 3 },
      ],
      [
        { text: 'py', syllabic: 'end' },
        { text: 'ond', syllabic: 'end', verse: 2 },
        { text: 'b', verse: 3 },
      ],
      [{ text: 'birth' }, { text: 'verse one', verse: 2 }, { text: 'c', verse: 3 }],
      [
        { text: 'day', extend: true },
        { text: 'd', verse: 3 },
      ],
    ])
    expect(lyrics(1)).toEqual([
      [
        { text: 'here', verse: 2 },
        { text: 'e', verse: 3 },
      ],
      undefined,
      [{ text: 'to' }, { text: 'f', verse: 3 }],
      [{ text: 'g', verse: 3 }],
    ])
    expect(lyrics(2)).toEqual([[{ text: 'you' }, { text: 'h', verse: 3 }]])
    expect(report).toEqual([])
    const extra = importAbc(tune('C8|\nw:one two'))
    expect(whats(extra.report)).toEqual(['lyric syllables with no note'])
  })

  it('music ABC continues a line of words with +: and starts no new verse', () => {
    const { doc, report } = importAbc(
      tune('C2 D2 E2 F2|\nw: one two-\n+: three\n+: four\nw: a b\n+: c d'),
    )
    expect(track(doc, 0).map((e) => e.lyric?.map((l) => [l.verse ?? 1, l.text]))).toEqual([
      [
        [1, 'one'],
        [2, 'a'],
      ],
      [
        [1, 'two'],
        [2, 'b'],
      ],
      [
        [1, 'three'],
        [2, 'c'],
      ],
      [
        [1, 'four'],
        [2, 'd'],
      ],
    ])
    expect(track(doc, 0).map((e) => e.lyric![0]!.syllabic)).toEqual([
      undefined,
      'begin',
      'end',
      undefined,
    ])
    expect(report).toEqual([])
  })

  it('music ABC picks a tune by X number and reports the others', () => {
    const file =
      '%abc-2.1\nL:1/4\n\nX:1\nT:First\nK:C\nC4|\n\nX:2\nT:Second\nK:G\nG4|\n\nX:3\nT:Third\nK:D\nD4|\n'
    expect(abcTunes(file)).toEqual([
      { x: 1, title: 'First' },
      { x: 2, title: 'Second' },
      { x: 3, title: 'Third' },
    ])
    const first = importAbc(file)
    expect(first.doc.meta.title).toBe('First')
    // the file header's L: applies to every tune
    expect(track(first.doc, 0)).toEqual([{ pitch: 60, dur: { base: 1 } }])
    expect(first.report).toEqual([
      { kind: 'dropped', what: '2 more tunes in the file (one tune is imported)' },
    ])
    const second = importAbc(new TextEncoder().encode(file), { tune: 2 })
    expect(second.doc.meta.title).toBe('Second')
    expect(pitches(track(second.doc, 0))).toEqual([67])
    expect(() => importAbc(file, { tune: 9 })).toThrow(/no tune X:9/)
    expect(() => importAbc('just text\n')).toThrow(/no tune/)
    expect(() => importAbc('X:1\nT:No key\n')).toThrow(/K:/)
  })

  it('music ABC reports what it cannot keep and never invents notes', () => {
    const source = tune('C D E F G A B c|"(Am)"c ^/c d $ e f g a b|y C2 !ppp! D2 m4 c4|\ns:!f! * *')
    const { doc, report } = importAbc(source)
    // every written note is there, and nothing else
    const sounding = doc.sections[0]!.bars.flatMap((b) =>
      b.notes.melody!.filter((e) => e.pitch !== null),
    )
    expect(sounding.length).toBe(8 + 8 + 2 + 1)
    expect(whats(report)).toEqual(
      expect.arrayContaining([
        'alternative chord symbol (Am)',
        'quarter-tone accidental written as a semitone',
        'unrecognized ABC text "$"',
        'symbol line (s:)',
      ]),
    )
    expect(report.every((r) => r.kind === 'dropped' || r.kind === 'approximated')).toBe(true)
  })
})

describe('music ABC export', () => {
  it('music ABC spells black keys from the key signature: flats in flat keys', () => {
    const doc = newScore('Spelling')
    doc.tracks = doc.tracks.filter((t) => t.id === 'melody')
    const q = (pitch: number): NoteEvent => ({ pitch, dur: { base: 4 } })
    bars(doc).forEach((bar) => delete bar.chords)
    bars(doc)[0]!.key = 'F major'
    bars(doc)[0]!.notes.melody = [q(70), q(65), q(63), q(60)]
    bars(doc)[1]!.key = 'D major'
    bars(doc)[1]!.notes.melody = [q(66), q(73), q(70), q(62)]
    const { text } = exportAbc(doc)
    // Bb from the signature, Eb written; F# and C# from the signature, A# written
    expect(text).toContain('K:F')
    expect(text).toMatch(/B2 F2 _E2 C2/)
    expect(text).toMatch(/F2 c2 \^A2 D2/)
    expect(pitches(track(importAbc(text).doc, 0))).toEqual([70, 65, 63, 60])
  })
  it('music ABC writes the accidental of a note another voice of the bar altered', () => {
    const doc = newScore('Voices')
    doc.tracks = doc.tracks.filter((t) => t.id === 'melody')
    const q = (pitch: number, voice?: 2 | 3): NoteEvent => ({
      pitch,
      dur: { base: 4 },
      ...(voice ? { voice } : {}),
    })
    doc.sections[0]!.bars = [
      {
        // F sharp in the first voice, F natural in the second, F sharp again in the third,
        // and an F an octave higher, which nothing altered
        notes: {
          melody: [
            ...[q(66), q(66), q(67), q(67)],
            ...[q(65, 2), q(65, 2), q(77, 2), q(60, 2)],
            ...[q(66, 3), q(66, 3), q(66, 3), q(64, 3)],
          ],
        },
      },
      // the next bar starts from the key signature
      { notes: { melody: [q(65), q(65), q(65), q(65)] } },
    ]
    const { text } = exportAbc(doc)
    expect(text).toContain('^F2 F2 G2 G2 & =F2 F2 f2 C2 & ^F2 F2 F2 E2 | F2 F2 F2 F2 |]')
    const back = importAbc(text).doc
    expect([0, 1].map((bar) => pitches(track(back, bar)))).toEqual(
      doc.sections[0]!.bars.map((bar) => pitches(bar.notes.melody!)),
    )
  })

  it('music ABC writes auto drum hits at their General MIDI keys so they read back as drums', () => {
    // the new score's band: kick, snare and hat auto tracks
    const doc = newScore()
    const { text } = exportAbc(doc)
    const back = importAbc(text).doc
    // each comes back as its drum's General MIDI (acoustic) sound
    const sounds = { kick: 'kickDrum', snare: 'snareDrum', hat: 'hiHat' }
    for (const [drum, sound] of Object.entries(sounds)) {
      expect(doc.tracks.some((t) => t.id === drum)).toBe(true)
      expect(back.tracks.find((t) => t.id === drum)?.instrument.preset, drum).toBe(sound)
    }
    expect(back.tracks.some((t) => t.instrument.preset === 'bongos')).toBe(false)
  })

  const FIXTURES = [
    tune(
      '"D"FA (3ABA d2 dc|"G"B>c dB "A7"A2 z2|[1 !p!(3efg ^g-g a4:|[2 [df]4 {/g}f2 !fermata!e2||\n' +
        'w:one two three four five six sev-en eight',
      'M:4/4\nL:1/8\nQ:1/4=110\nK:D',
    ),
    [
      'X:3',
      'T:Parts and voices',
      'M:3/4',
      'L:1/8',
      'Q:3/8=50',
      'P:ABA',
      'V:1 name="Flute"',
      'V:2 name="Cello"',
      'K:Bb',
      'P:A',
      'V:1',
      '%%MIDI program 73',
      '|:"Bb"d2 c2 B2|!<(!(A B c) !<)!d3/2e/ & F6|"F7"[Ac]6 !D.C.!:|',
      'w:la la la la la la li-ne _',
      'V:2',
      '%%MIDI program 42',
      '|:B,,6|F,,6|F,,6:|',
      'P:B',
      'T:Middle',
      'V:1',
      "[K:G] {ga}b2 a2 g2|(5:4:5f/g/a/b/c'/ d4|!segno!G6|]",
      'V:2',
      '[K:G] G,6|D,6|G,,6|]',
    ].join('\n') + '\n',
    tune(
      '!mf!c>d e<f g2 [Q:1/4=80] a2|!trill(!b4 !uppermordent!a2 !lowermordent!g2|"^espr."!arpeggio![CEG]8|' +
        'C,8 & z2 "C"x2 "G"x4|',
      'M:4/4\nL:1/8\nK:F',
    ),
  ]

  it('music ABC round-trips feature fixtures deep-equal', () => {
    for (const source of FIXTURES) {
      const first = importAbc(source, { defaultMix: false })
      const written = exportAbc(first.doc)
      const second = importAbc(written.text, { defaultMix: false })
      expect(second.doc.sections, written.text).toEqual(first.doc.sections)
      expect(second.doc.form).toEqual(first.doc.form)
      expect(second.doc.global).toEqual(first.doc.global)
      expect(second.doc.tracks).toEqual(first.doc.tracks)
      expect(second.report.filter((r) => r.kind === 'dropped')).toEqual([])
      // and the writing is stable
      expect(exportAbc(second.doc).text).toBe(written.text)
    }
  })

  it('music ABC exports the Canon and reads back every note', () => {
    const canon = parseMusicFile(
      readFileSync(
        new URL(
          '../../music-library/library/pieces/classical-pachelbel-canon.gladmusic',
          import.meta.url,
        ),
      ),
    )
    const { text, report } = exportAbc(canon)
    expect(text).toMatch(/^X:1\nT:Canon in D\n/)
    const back = importAbc(text, { defaultMix: false })
    expect(back.report).toEqual([])
    expect(notesOf(back.doc)).toEqual(notesOf(canon))
    expect(back.doc.tracks.map((t) => [t.id, t.name])).toEqual(
      canon.tracks.map((t) => [t.id, t.name]),
    )
    expect(whats(report)).toContain('synthesizer master settings and random seed')
  })

  it('music ABC exports the starter and reads back every note', () => {
    // the editor's new song (apps/music/src/starter.ts): auto tracks only
    const doc = newScore('New song')
    doc.sections[0]!.bars = ['C', 'G', 'Am', 'F', 'C', 'G', 'Am', 'F'].map((symbol) => ({
      chords: [{ beat: 1, symbol }],
      notes: {},
    }))
    const expected = structuredClone(doc)
    const contexts = sectionContexts(doc, doc.sections[0]!)
    const written = doc.sections[0]!.bars.map((bar, i) => ({
      bar: structuredClone(bar),
      ...contexts[i]!,
    }))
    materialize(doc, written)
    expected.sections[0]!.bars = written.map((w) => w.bar)
    // the drums' hits are written at their General MIDI keys
    for (const track of expected.tracks.filter((t) => DRUM_PRESETS.includes(t.instrument.preset)))
      for (const bar of expected.sections[0]!.bars)
        bar.notes[track.id] = (bar.notes[track.id] ?? []).map((e) =>
          e.pitch === null ? e : { ...e, pitch: drumKeyForPreset(track.instrument.preset)! },
        )
    expected.tracks = expected.tracks.map((t) => ({ ...t, kind: 'notes' as const }))
    const { text, report } = exportAbc(doc)
    const back = importAbc(text, { defaultMix: false }).doc
    const strip = (d: MusicDoc) =>
      notesOf(d).map((bar) => bar.map((events) => events.map((e) => e.slice(0, 5))))
    expect(strip(back)).toEqual(strip(expected as MusicDoc))
    expect(bars(back).map((b) => b.chords)).toEqual(doc.sections[0]!.bars.map((b) => b.chords))
    expect(whats(report)).toContain('auto track written out as notes')
  })

  it('music ABC exports chord symbols between notes on spacers', () => {
    const doc = newScore('Spacers')
    doc.tracks = doc.tracks.filter((t) => t.kind === 'notes')
    doc.sections[0]!.bars = [
      {
        chords: [
          { beat: 1, symbol: 'C' },
          { beat: 2, symbol: 'Am' },
        ],
        notes: { melody: [{ pitch: 60, dur: { base: 1 } }] },
      },
    ]
    const { text } = exportAbc(doc)
    // when one chord has no note at its beat, all of the bar's ride on spacers
    expect(text).toContain('C8 & "C"x2 "Am"x6 |]')
    const back = importAbc(text).doc
    expect(bars(back)[0]!.chords).toEqual(doc.sections[0]!.bars[0]!.chords)
    expect(track(back, 0, 'melody', 0)).toEqual([{ pitch: 60, dur: { base: 1 } }])
  })

  it('music ABC writes a bar tempo at its own bar when a ramp ends there', () => {
    const doc = newScore('Ramp then tempo')
    doc.tracks = doc.tracks.filter((t) => t.kind === 'notes')
    doc.global.bpm = 120
    const whole: Bar = { notes: { melody: [{ pitch: 60, dur: { base: 1 } }] } }
    doc.sections[0]!.bars = [
      { ...whole, ramp: { bpm: 80, bars: 1 } },
      { ...whole, tempo: 140 },
      whole,
    ]
    const { text } = exportAbc(doc)
    const bodyBars = text.slice(text.indexOf('\n', text.indexOf('K:'))).split('|')
    expect(bodyBars[1]).toContain('[Q:1/4=140]')
    expect(text).not.toContain('[Q:1/4=80]')
  })

  it('music ABC keeps a percent sign in the title and the words', () => {
    const { doc } = importAbc('X:1\nT:50\\% off % a note\nL:1/4\nK:C\nCD|\nw:50\\% la\n')
    for (const d of [doc, importAbc(exportAbc(doc).text).doc]) {
      expect(d.meta.title).toBe('50% off')
      const events = Object.values(d.sections[0]!.bars[0]!.notes)[0]!
      expect(events.map((e) => e.lyric?.[0]?.text)).toEqual(['50%', 'la'])
    }
  })

  it('music ABC reports export losses', () => {
    const doc = newScore('Losses')
    doc.tracks = doc.tracks.filter((t) => t.kind === 'notes')
    doc.sections[0]!.bars = [
      {
        notes: {
          melody: [
            { pitch: 60, dur: { base: 4 }, vel: 0.5, trem: { marks: 1 } },
            { pitch: 62, chord: [65], chordVel: [0.4], dur: { base: 4 }, ottava: '8va' },
            {
              pitch: 64,
              dur: { base: 4 },
              hairpin: 'cresc',
              hairpinText: { text: 'cresc.' },
              rehearsal: 'A',
            },
            {
              pitch: 65,
              dur: { base: 4 },
              hairpin: 'end',
              orn: { type: 'delayedTurn', upper: 67, lower: 64 },
            },
          ],
        },
        ramp: { bpm: 80, bars: 1 },
      },
      {
        notes: { melody: [{ pitch: 60, dur: { base: 1 }, pedalAt: [{ at: 96, pedal: 'down' }] }] },
      },
    ]
    const { report } = exportAbc(doc)
    expect(whats(report)).toEqual(
      expect.arrayContaining([
        'note velocities',
        'tremolo',
        'chord velocities',
        'octave line',
        'text crescendo written as a hairpin',
        'rehearsal mark written as text',
        'delayed turn written as a turn',
        'pedal mark inside a note',
        'tempo ramp written as a tempo change at its end',
        'synthesizer instrument parameters and mixer settings',
      ]),
    )
  })

  it('music ABC to MusicXML keeps the notes', async () => {
    for (const source of FIXTURES) {
      const abc = importAbc(source, { defaultMix: false }).doc
      const xml = await importMusicXml(exportMusicXml(abc).text, { defaultMix: false })
      const strip = (d: MusicDoc) =>
        notesOf(d).map((bar) =>
          bar.map((events) => events.map((e) => [e[0], e[1], e[2], e[3], e[5], e[6]])),
        )
      // MusicXML flattens sections in form order, as notesOf does
      expect(strip(xml.doc)).toEqual(strip(abc))
    }
  })
})
