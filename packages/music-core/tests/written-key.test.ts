// SPDX-License-Identifier: Apache-2.0
import { expect, it } from 'vitest'
import { exportAbc } from '../src/interchange/abc'
import { exportMusicXml, importMusicXml } from '../src/interchange/musicxml'
import { newScore, type MusicDoc, type NoteEvent } from '../src/model'
import { parseKey, parsePitchName } from '../src/theory'
import { writtenKey, writtenName } from '../src/written-key'

const key = (name: string) => parseKey(name)!
const written = (name: string, of: string, transpose: number) =>
  writtenName(parsePitchName(name)!, key(of), transpose, [name])

it('a part reads the song’s key moved by its transposition', () => {
  expect(writtenKey(key('C major'), -2).tonic).toBe('D')
  expect(writtenKey(key('Eb major'), -9).tonic).toBe('C')
  expect(writtenKey(key('A minor'), -7)).toMatchObject({ tonic: 'E', mode: 'minor' })
  // whole octaves keep the key and its name
  expect(writtenKey(key('Gb major'), -12).tonic).toBe('Gb')
  expect(writtenKey(key('C major')).tonic).toBe('C')
})

it('a written note keeps the accidental’s side of the sounding one', () => {
  expect(written('C4', 'C major', -2)).toBe('D4')
  expect(written('Bb3', 'C major', -2)).toBe('C4')
  expect(written('B3', 'C major', -2)).toBe('C#4')
  expect(written('F#4', 'C major', -2)).toBe('G#4')
  expect(written('Gb4', 'C major', -2)).toBe('Ab4')
  expect(written('E2', 'C major', -12)).toBe('E3')
  // the octave of B# and Cb
  expect(written('A#3', 'C major', -2)).toBe('B#3')
  expect(written('Bbb3', 'C major', -2)).toBe('Cb4')
})

it('every written name is the pitch its player reads, in every key and transposition', () => {
  for (const tonic of ['C', 'G', 'B', 'F#', 'C#', 'F', 'Ab', 'Gb', 'Cb'])
    for (const mode of ['major', 'minor']) {
      const info = parseKey(`${tonic} ${mode}`)
      if (!info) continue
      for (const transpose of [-21, -14, -12, -9, -7, -3, -2, -1, 2, 3, 5, 6, 12])
        for (let midi = 40; midi < 90; midi++)
          expect(parsePitchName(writtenName(midi, info, transpose))).toBe(midi - transpose)
    }
})

function song(key: string, transpose: number, notes: NoteEvent[], chord?: string): MusicDoc {
  const doc = newScore()
  doc.global.key = key
  doc.tracks = [{ ...doc.tracks[0]!, transpose }]
  const bar = { notes: { [doc.tracks[0]!.id]: notes } }
  doc.sections = [
    { id: 'a', name: 'A', bars: [chord ? { ...bar, chords: [{ beat: 1, symbol: chord }] } : bar] },
  ]
  doc.form = ['a']
  return doc
}
const again = async (doc: MusicDoc) =>
  (await importMusicXml(exportMusicXml(doc).text, { defaultMix: false })).doc
const notesOf = (doc: MusicDoc) => doc.sections[0]!.bars[0]!.notes[doc.tracks[0]!.id]!

it('a written key past seven accidentals comes back as the song’s own', async () => {
  // E major is C sharp major for an alto saxophone, written as D flat major
  const doc = song('E major', -9, [{ pitch: 69, spelled: ['G##4'], dur: { base: 1 } }], 'E')
  const back = await again(doc)
  expect(back.global.key).toBe('E major')
  expect(back.sections[0]!.bars[0]!.chords).toEqual([{ beat: 1, symbol: 'E' }])
  expect(notesOf(back)[0]).toMatchObject({ pitch: 69, spelled: ['G##4'] })
})

it('an ornament’s sign comes back on the letter beside the sounding note', async () => {
  const orn = { type: 'trill' as const, upper: 63, accUpper: -1 as const }
  const back = await again(song('C major', -2, [{ pitch: 62, dur: { base: 1 }, orn }]))
  expect(notesOf(back)[0]!.orn).toMatchObject({ upper: 63, accUpper: -1 })
})

it('a transposition of one staff leaves the part’s other staff', async () => {
  const note = (staff: number) =>
    `<note><pitch><step>C</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><staff>${staff}</staff></note>`
  const { doc, report } = await importMusicXml(
    `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><transpose number="2"><chromatic>0</chromatic><octave-change>-1</octave-change></transpose></attributes>${note(1)}<backup><duration>4</duration></backup>${note(2)}</measure></part></score-partwise>`,
    { defaultMix: false },
  )
  expect(report).toEqual([])
  expect(doc.tracks.map((t) => t.transpose)).toEqual([undefined, -12])
  const { notes } = doc.sections[0]!.bars[0]!
  expect(doc.tracks.map((t) => notes[t.id]!.map((e) => e.pitch))).toEqual([[60], [48]])
})

it('each staff reads its notes in its own written key', async () => {
  const note = (staff: number, step: string, more = '') =>
    `<note><pitch><step>${step}</step><octave>4</octave></pitch><duration>4</duration><type>whole</type><staff>${staff}</staff>${more}</note>`
  const trill = '<notations><ornaments><trill-mark/></ornaments></notations>'
  const { doc } = await importMusicXml(
    `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Two</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><key number="1"><fifths>0</fifths></key><key number="2"><fifths>2</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><transpose number="2"><chromatic>-2</chromatic></transpose></attributes>${note(1, 'E', trill)}<backup><duration>4</duration></backup>${note(2, 'E', trill)}</measure></part></score-partwise>`,
    { defaultMix: false },
  )
  expect(doc.global.key).toBe('C major')
  const { notes } = doc.sections[0]!.bars[0]!
  // E to F in C; E to F sharp in D, which sounds D to E
  expect(doc.tracks.map((t) => [notes[t.id]![0]!.pitch, notes[t.id]![0]!.orn!.upper])).toEqual([
    [64, 65],
    [62, 64],
  ])
})

it('ABC keeps the clef of the sounding notes', () => {
  const doc = song('C major', -12, [{ pitch: 50, dur: { base: 1 } }])
  expect(exportAbc(doc).text).toContain('clef=bass')
})
