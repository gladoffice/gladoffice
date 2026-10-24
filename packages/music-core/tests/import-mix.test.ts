// SPDX-License-Identifier: Apache-2.0
// The default mix of imported scores (docs/spec/music.md, Interchange › Default import mix).
import { describe, expect, it } from 'vitest'
import { importMidi } from '../src/interchange/midi'
import { importMusicXml } from '../src/interchange/musicxml'
import type { MusicDoc } from '../src/model'

const attrs = (staves = 1) =>
  `<attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>${staves > 1 ? `<staves>${staves}</staves>` : ''}</attributes>`
const whole = (step: string, octave: number, staff?: number) =>
  `<note><pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>4</duration><type>whole</type>${staff ? `<staff>${staff}</staff>` : ''}</note>`

interface Part {
  name: string
  program?: number
  staves?: number
}
/** A one-bar partwise score with the given parts, each holding a whole note per staff. */
function score(parts: Part[]): string {
  const list = parts
    .map(
      (p, i) =>
        `<score-part id="P${i + 1}"><part-name>${p.name}</part-name>${
          p.program
            ? `<midi-instrument id="P${i + 1}-I1"><midi-channel>${i + 1}</midi-channel><midi-program>${p.program}</midi-program></midi-instrument>`
            : ''
        }</score-part>`,
    )
    .join('')
  const body = parts
    .map((p, i) => {
      const staves = p.staves ?? 1
      const notes =
        staves === 1
          ? whole('C', 4)
          : Array.from({ length: staves }, (_, s) =>
              s === 0
                ? whole('E', 5, 1)
                : `<backup><duration>4</duration></backup>${whole('C', 3, s + 1)}`,
            ).join('')
      return `<part id="P${i + 1}"><measure number="1">${attrs(staves)}${notes}</measure></part>`
    })
    .join('')
  return `<?xml version="1.0"?><score-partwise version="4.0"><part-list>${list}</part-list>${body}</score-partwise>`
}
const mixOf = (doc: MusicDoc) =>
  doc.tracks.map((t) => [t.name, t.mix.pan, t.mix.gainDb, t.mix.reverbSend] as const)
const notesOf = (doc: MusicDoc) => doc.sections.map((s) => s.bars.map((b) => b.notes))

const QUARTET: Part[] = [
  { name: 'Violin I', program: 41 },
  { name: 'Violin II', program: 41 },
  { name: 'Viola', program: 42 },
  { name: 'Violoncello', program: 43 },
]

describe('music import mix', () => {
  it('music import mix spreads a string quartet like the stage', async () => {
    const { doc, mix, report } = await importMusicXml(score(QUARTET))
    expect(mixOf(doc)).toEqual([
      ['Violin I', -0.5, 0, 0.3],
      ['Violin II', 0.25, -1.5, 0.3],
      ['Viola', 0.55, -1.5, 0.3],
      ['Violoncello', -0.2, -1, 0.3],
    ])
    expect(mix.map((m) => m.track)).toEqual(['Violin I', 'Violin II', 'Viola', 'Violoncello'])
    expect(mix[0]).toMatchObject({ pan: -0.5, gainDb: 0, reverbSend: 0.3 })
    expect(mix[0]!.seat).toMatch(/violin 1 of 2/)
    // names win over programs, and abbreviations count: three violins sit L, C, R
    const trio = await importMusicXml(
      score([
        { name: 'Vln. 1' },
        { name: 'Violino II' },
        { name: 'Violine 3' },
        { name: 'Kontrabass' },
      ]),
    )
    expect(trio.doc.tracks.map((t) => t.mix.pan)).toEqual([-0.5, 0, 0.5, 0.2])
    // the same parts always get the same mix
    expect(mixOf((await importMusicXml(score(QUARTET))).doc)).toEqual(mixOf(doc))
    expect(report).toEqual([])
  })

  it('music import mix keeps a solo piano centred and voice with piano close', async () => {
    const piano = await importMusicXml(score([{ name: 'Piano', program: 1, staves: 2 }]))
    expect(mixOf(piano.doc)).toEqual([
      ['Piano 1', 0.1, 0, 0.3],
      ['Piano 2', -0.1, 0, 0.3],
    ])
    const flute = await importMusicXml(score([{ name: 'Flute', program: 74 }]))
    expect(flute.doc.tracks[0]!.mix.pan).toBe(0)
    const song = await importMusicXml(
      score([
        { name: 'Soprano', program: 53 },
        { name: 'Piano', program: 1, staves: 2 },
      ]),
    )
    expect(mixOf(song.doc)).toEqual([
      ['Soprano', 0, 0, 0.3],
      ['Piano 1', 0.15, 0, 0.3],
      ['Piano 2', -0.15, 0, 0.3],
    ])
    // a named voice counts even when the program is not a voice
    const lied = await importMusicXml(
      score([{ name: 'Voice' }, { name: 'Pianoforte', program: 1 }]),
    )
    expect(lied.doc.tracks.map((t) => t.mix.pan)).toEqual([0, 0])
  })

  it('music import mix seats mixed ensembles, lowers inner voices and the bass', async () => {
    const winds = await importMusicXml(
      score([
        { name: 'Flute', program: 74 },
        { name: 'Oboe', program: 69 },
        { name: 'Clarinet in B♭', program: 72 },
        { name: 'Horn in F', program: 61 },
        { name: 'Bassoon', program: 71 },
      ]),
    )
    expect(mixOf(winds.doc)).toEqual([
      ['Flute', -0.4, 0, 0.3],
      ['Oboe', -0.2, -1.5, 0.3],
      ['Clarinet in B♭', 0, -1.5, 0.3],
      ['Horn in F', 0.2, -1.5, 0.3],
      ['Bassoon', 0.4, -1, 0.3],
    ])
    // strings keep their seats among other instruments; a keyboard's staves stay together
    const canon = await importMusicXml(
      score([
        { name: 'Violin I', program: 41 },
        { name: 'Violin II', program: 41 },
        { name: 'Violin III', program: 41 },
        { name: 'Cello', program: 43 },
        { name: 'Continuo', program: 7, staves: 2 },
      ]),
    )
    expect(mixOf(canon.doc)).toEqual([
      ['Violin I', -0.5, 0, 0.3],
      ['Violin II', 0, -1.5, 0.3],
      ['Violin III', 0.5, -1.5, 0.3],
      ['Cello', -0.2, -1.5, 0.3],
      ['Continuo 1', 0.1, -1, 0.3],
      ['Continuo 2', -0.1, -1, 0.3],
    ])
  })

  it('music import mix never changes notes and is reported as information', async () => {
    const xml = score([...QUARTET, { name: 'Piano', program: 1, staves: 2 }])
    const mixed = await importMusicXml(xml)
    const plain = await importMusicXml(xml, { defaultMix: false })
    expect(notesOf(mixed.doc)).toEqual(notesOf(plain.doc))
    expect(mixed.doc.tracks.map((t) => t.instrument)).toEqual(
      plain.doc.tracks.map((t) => t.instrument),
    )
    expect(mixed.doc.master).toEqual(plain.doc.master)
    expect(mixed.report).toEqual(plain.report)
    expect(plain.mix).toEqual([])
    expect(plain.doc.tracks.every((t) => t.mix.pan === 0 && t.mix.reverbSend === 0)).toBe(true)
    // only the mix differs
    const strip = (doc: MusicDoc) => ({
      ...doc,
      tracks: doc.tracks.map((t) => ({ ...t, mix: null })),
    })
    expect(strip(mixed.doc)).toEqual(strip(plain.doc))
    expect(mixed.mix).toHaveLength(mixed.doc.tracks.length)
  })

  it('music MIDI import gets the default mix per source track', () => {
    const vlq = (value: number) => {
      const bytes = [value & 127]
      while ((value = Math.floor(value / 128))) bytes.unshift((value & 127) | 128)
      return bytes
    }
    const ascii = (s: string) => [...new TextEncoder().encode(s)]
    const be = (n: number, length: number) =>
      Array.from({ length }, (_, i) => Math.floor(n / 256 ** (length - 1 - i)) % 256)
    const track = (name: string, channel: number, program: number, pitch: number) => {
      const name3 = ascii(name)
      const bytes = [
        0,
        255,
        3,
        ...vlq(name3.length),
        ...name3,
        0,
        0xc0 | channel,
        program,
        0,
        0x90 | channel,
        pitch,
        100,
        ...vlq(1920),
        0x80 | channel,
        pitch,
        0,
        0,
        255,
        47,
        0,
      ]
      return [...ascii('MTrk'), ...be(bytes.length, 4), ...bytes]
    }
    const parts = [
      track('Violin I', 0, 40, 76),
      track('Violin II', 1, 40, 72),
      track('Viola', 2, 41, 64),
      track('Cello', 3, 42, 48),
    ]
    const bytes = Uint8Array.from([
      ...ascii('MThd'),
      0,
      0,
      0,
      6,
      0,
      1,
      0,
      parts.length,
      ...be(480, 2),
      ...parts.flat(),
    ])
    const { doc, mix } = importMidi(bytes)
    expect(mixOf(doc)).toEqual([
      ['Violin I', -0.5, 0, 0.3],
      ['Violin II', 0.25, -1.5, 0.3],
      ['Viola', 0.55, -1.5, 0.3],
      ['Cello', -0.2, -1, 0.3],
    ])
    expect(mix).toHaveLength(4)
    const plain = importMidi(bytes, { defaultMix: false })
    expect(notesOf(plain.doc)).toEqual(notesOf(doc))
    expect(plain.doc.tracks.every((t) => t.mix.pan === 0)).toBe(true)
  })
})
