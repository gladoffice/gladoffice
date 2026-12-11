// SPDX-License-Identifier: Apache-2.0
// MusicXML's tempo ramps and sound-only dynamics (docs/spec/music/interchange.md, MusicXML ›
// Played tempo and loudness).
import { describe, expect, it } from 'vitest'
import { exportMusicXml, importMusicXml as importWithMix } from '../src/interchange/musicxml'
import type { MusicDoc, NoteEvent } from '../src/model'

const importMusicXml: typeof importWithMix = (input, options = {}) =>
  importWithMix(input, { defaultMix: false, ...options })
const attrs = (staves = 1) =>
  `<attributes><divisions>12</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>${staves > 1 ? `<staves>${staves}</staves>` : ''}</attributes>`
const q = (staff = 1) =>
  `<note><pitch><step>C</step><octave>${staff === 1 ? 5 : 3}</octave></pitch><duration>12</duration><voice>${staff}</voice><type>quarter</type><staff>${staff}</staff></note>`
const bar = (staff = 1) => q(staff).repeat(4)
const metronome = (bpm: number) =>
  `<direction><direction-type><metronome><beat-unit>quarter</beat-unit><per-minute>${bpm}</per-minute></metronome></direction-type><sound tempo="${bpm}"/></direction>`
const words = (text: string, extra = '') =>
  `<direction><direction-type><words>${text}</words></direction-type>${extra}</direction>`
const dynamic = (mark: string, sound: string, staff = 1) =>
  `<direction><direction-type><dynamics><${mark}/></dynamics></direction-type><staff>${staff}</staff><sound dynamics="${sound}"/></direction>`
const soundOnly = (sound: string, staff = 1) =>
  `<direction><direction-type><words/></direction-type><staff>${staff}</staff><sound dynamics="${sound}"/></direction>`
/** One part of the given measures; the first starts at 120 BPM. */
const score = (measures: string[], staves = 1) =>
  `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1">${measures
    .map(
      (m, i) =>
        `<measure number="${i + 1}">${i ? '' : attrs(staves) + metronome(120)}${m}</measure>`,
    )
    .join('')}</part></score-partwise>`
const bars = (doc: MusicDoc) => doc.sections[0]!.bars
const events = (doc: MusicDoc, track = 'track1'): NoteEvent[] =>
  bars(doc).flatMap((b) => b.notes[track] ?? [])
/** a quarter note's place: half a bar in */
const half = q() + q()

describe('music MusicXML played tempo', () => {
  it('music MusicXML imports a rit. without a target as a default ramp to the next tempo', async () => {
    // nothing after it: to the score's end, at 0.75 × the tempo
    const open = await importMusicXml(score([bar(), words('rit.') + bar(), bar()]))
    expect(open.report).toEqual([])
    expect(bars(open.doc)[1]!.ramp).toEqual({ bpm: 90, bars: 2 })
    // a tempo that goes the other way ends it at the bar line before it
    const back = await importMusicXml(
      score([bar(), words('rall.') + bar(), bar(), metronome(140) + bar()]),
    )
    expect(bars(back.doc)[1]!.ramp).toEqual({ bpm: 90, bars: 2 })
    expect(bars(back.doc)[3]!.tempo).toBe(140)
    const accel = await importMusicXml(score([bar(), words('accel.') + bar(), bar()]))
    expect(bars(accel.doc)[1]!.ramp).toEqual({ bpm: 160, bars: 2 })
  })

  it('music MusicXML imports a ramp to a tempo that goes its way as its target', async () => {
    const rit = await importMusicXml(
      score([bar(), words('rit.') + bar(), bar(), metronome(80) + bar()]),
    )
    expect(rit.report).toEqual([])
    expect(bars(rit.doc)[1]!.ramp).toEqual({ bpm: 80, bars: 2 })
    // a target inside a bar: the ramp ends at the bar line before it, the change plays there
    const accel = await importMusicXml(
      score([bar(), words('accel.') + bar(), half + metronome(150) + half]),
    )
    expect(bars(accel.doc)[1]!.ramp).toEqual({ bpm: 150, bars: 1 })
    expect(bars(accel.doc)[2]!.tempoAt).toEqual([{ at: 96, bpm: 150 }])
  })

  it('music MusicXML starts a ramp at its tick inside the bar', async () => {
    const { doc, report } = await importMusicXml(score([bar(), half + words('rit.') + half, bar()]))
    expect(report).toEqual([])
    expect(bars(doc)[1]!.ramp).toEqual({ bpm: 90, bars: 2, at: 96 })
    // a second ramp in that bar is reported, the first kept
    const twice = await importMusicXml(
      score([words('rit.') + q() + words('accel.') + q() + q() + q(), bar()]),
    )
    expect(bars(twice.doc)[0]!.ramp).toEqual({ bpm: 90, bars: 1 })
    expect(twice.report.map((r) => r.what)).toEqual(['rit./accel. in a bar that already has one'])
  })

  it('music MusicXML sets the tempo before the ramp at a tempo', async () => {
    const { doc, report } = await importMusicXml(
      score([bar(), words('rit.') + bar(), half + words('a tempo') + half]),
    )
    expect(report).toEqual([])
    expect(bars(doc)[1]!.ramp).toEqual({ bpm: 90, bars: 1 })
    expect(bars(doc)[2]!.tempoAt).toEqual([{ at: 96, bpm: 120 }])
    expect(events(doc)[10]!.words).toEqual(['a tempo'])
    // Tempo I: the opening tempo
    const first = await importMusicXml(
      score([bar(), metronome(80) + bar(), words('Tempo I') + bar()]),
    )
    expect(bars(first.doc)[2]!.tempo).toBe(120)
    // a tempo with no ramp before it is only shown
    const plain = await importMusicXml(score([bar(), words('a tempo') + bar()]))
    expect(bars(plain.doc)[1]!.tempo).toBeUndefined()
    expect(events(plain.doc)[4]!.words).toEqual(['a tempo'])
  })
})

describe('music MusicXML sound-only dynamics', () => {
  it('music MusicXML imports sound dynamics without a written dynamic as soundLevel', async () => {
    const { doc, report } = await importMusicXml(
      score([soundOnly('80') + q() + soundOnly('106.67') + q() + soundOnly('200') + q() + q()]),
    )
    expect(report).toEqual([])
    // velocity 72 lies between mp (64, 0.55) and mf (80, 0.7); 96 is f; above 127 is ffff
    expect(events(doc).map((e) => e.soundLevel)).toEqual([0.625, 0.85, 1.3, undefined])
    // with a written dynamic it is only that dynamic's hint
    const written = await importMusicXml(score([dynamic('p', '54.44') + bar()]))
    expect(events(written.doc)[0]).toMatchObject({ dyn: 'p' })
    expect(events(written.doc)[0]!.soundLevel).toBeUndefined()
  })

  it("music MusicXML lets a staff without dynamics follow its part's sound dynamics", async () => {
    const backup = '<backup><duration>48</duration></backup>'
    const xml = score(
      [
        dynamic('p', '54.44') +
          q() +
          soundOnly('106.67') +
          q() +
          dynamic('sf', '124') +
          q() +
          q() +
          backup +
          bar(2),
      ],
      2,
    )
    const { doc, report } = await importMusicXml(xml)
    expect(report).toEqual([])
    expect(events(doc, 'track2').map((e) => e.soundLevel)).toEqual([
      0.4,
      0.85,
      undefined,
      undefined,
    ])
    expect(events(doc, 'track1')[1]!.soundLevel).toBe(0.85)
    // a staff with a dynamic of its own keeps its own
    const own = score(
      [dynamic('p', '54.44') + bar() + backup + dynamic('f', '106.67', 2) + bar(2)],
      2,
    )
    expect(events((await importMusicXml(own)).doc, 'track2')[0]).toEqual(
      expect.not.objectContaining({ soundLevel: expect.anything() }),
    )
  })

  it('music MusicXML round-trips a mid-bar ramp and soundLevel', async () => {
    const { doc } = await importMusicXml(
      score([soundOnly('80') + bar(), half + words('rit.') + half, bar(), metronome(100) + bar()]),
    )
    expect(bars(doc)[1]!.ramp).toEqual({ bpm: 100, bars: 2, at: 96 })
    const exported = exportMusicXml(doc)
    expect(exported.report).toEqual([])
    const again = await importMusicXml(exported.text)
    expect(again.report).toEqual([])
    expect(again.doc).toEqual(doc)
  })
})
