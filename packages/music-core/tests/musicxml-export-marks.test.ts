// SPDX-License-Identifier: Apache-2.0
// Marks a MusicXML export must carry back unchanged (docs/spec/music/interchange.md, MusicXML).
import { describe, expect, it } from 'vitest'
import { arrange } from '../src/arrange'
import { parseMusicFile, serialize } from '../src/file'
import { readFile } from 'node:fs/promises'
import { exportMusicXml, importMusicXml as importWithMix } from '../src/interchange/musicxml'
import { defaultParams, newScore, type MusicDoc, type NoteEvent } from '../src/model'

const importMusicXml: typeof importWithMix = (input, options = {}) =>
  importWithMix(input, { defaultMix: false, ...options })
const q = (pitch: number | null, extra: Partial<NoteEvent> = {}): NoteEvent => ({
  pitch,
  dur: { base: 4 },
  ...extra,
})
/** Four bars of quarters on each named piano track, track1, track2 … */
function piece(...names: string[]): MusicDoc {
  const doc = newScore('Marks')
  const melody = doc.tracks.find((t) => t.id === 'melody')!
  doc.tracks = names.map((name, i) => ({
    ...structuredClone(melody),
    id: `track${i + 1}`,
    name,
    instrument: { preset: 'piano', params: defaultParams('piano') },
  }))
  for (const bar of doc.sections[0]!.bars) {
    delete bar.chords
    for (const track of doc.tracks) bar.notes[track.id] = [q(72), q(71), q(69), q(67)]
  }
  return doc
}
const bars = (doc: MusicDoc) => doc.sections[0]!.bars
const back = async (doc: MusicDoc) => (await importMusicXml(exportMusicXml(doc).text)).doc

describe('MusicXML export marks', () => {
  it('musicxml round-trips a rit. that is only shown', async () => {
    const doc = piece('Melody')
    // the tempo already slowed before the rit.; a word with "a tempo" keeps its order
    bars(doc)[1]!.tempoAt = [{ at: 24, bpm: 80 }]
    bars(doc)[1]!.notes.track1![1]!.words = ['rit.']
    bars(doc)[2]!.notes.track1![0]!.words = ['ritard.', 'a tempo']
    bars(doc)[3]!.notes.track1![2]!.words = ['accel.']
    expect(bars(await back(doc))).toEqual(bars(doc))
  })

  it('musicxml round-trips an ornament accidental the key spells on another letter', async () => {
    const doc = piece('Melody')
    // D major spells 70 A♯ and 63 D♯; the turn's natural C wants B♭, the mordent's flat D wants E♭
    doc.global.key = 'D major'
    bars(doc)[0]!.notes.track1![0] = q(70, {
      orn: { type: 'turn', upper: 72, lower: 69, accUpper: 0 },
    })
    bars(doc)[0]!.notes.track1![1] = q(63, { orn: { type: 'mordent', lower: 61, accLower: -1 } })
    const read = await back(doc)
    // and the file's names stay the notes'
    bars(doc)[0]!.notes.track1![0]!.spelled = ['Bb4']
    bars(doc)[0]!.notes.track1![1]!.spelled = ['Eb4']
    expect(bars(read)).toEqual(bars(doc))
  })

  it('musicxml keeps the voice numbers our export writes', async () => {
    const doc = piece('Melody')
    const voice = (v: 2 | 3 | 5) => [q(48, { voice: v, dur: { base: 1 } })]
    // voices 1 and 3; then 1, 2, 3 and 5 (a fifth voice number in a bar of four)
    bars(doc)[1]!.notes.track1!.push(...voice(3))
    bars(doc)[2]!.notes.track1!.push(...voice(2), ...voice(3), ...voice(5))
    bars(doc)[3]!.notes.track1!.push(...voice(5))
    expect(bars(await back(doc))).toEqual(bars(doc))
  })

  it('musicxml round-trips a cross-staff slur of a grand staff', async () => {
    // two hands by name, and two staves of one part whatever their names
    for (const [names, part] of [
      [['Right hand', 'Left hand'], undefined],
      [['Upper', 'Lower'], 'P1'],
    ] as const) {
      const doc = piece(...names)
      if (part) for (const track of doc.tracks) track.part = part
      bars(doc)[1]!.notes.track1![2]!.slur = { start: [1] }
      bars(doc)[2]!.notes.track2![1]!.slur = { end: [1] }
      const again = await back(doc)
      expect(bars(again)).toEqual(bars(doc))
      expect(again.tracks.map((t) => t.part)).toEqual(['P1', 'P1'])
    }
    // two pianos stay two parts, and another program's brace joins nothing
    const two = await back(piece('Piano', 'Piano'))
    expect(two.tracks.map((t) => t.part)).toEqual([undefined, undefined])
    const theirs = exportMusicXml(piece('Right hand', 'Left hand')).text.replaceAll(
      'gladoffice:export',
      'other',
    )
    const read = await importMusicXml(theirs)
    expect(read.doc.tracks.map((t) => t.part)).toEqual([undefined, undefined])
  })

  it('musicxml gives an ornament on an unpitched note its own key', async () => {
    const xml = `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Triangle</part-name><score-instrument id="P1-I82"><instrument-name>Open Triangle</instrument-name></score-instrument><midi-instrument id="P1-I82"><midi-channel>10</midi-channel><midi-unpitched>82</midi-unpitched></midi-instrument></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>12</divisions><time><beats>2</beats><beat-type>4</beat-type></time></attributes><note><unpitched><display-step>E</display-step><display-octave>4</display-octave></unpitched><duration>24</duration><instrument id="P1-I82"/><voice>1</voice><type>half</type><notations><ornaments><trill-mark/><wavy-line type="start" number="1"/><wavy-line type="stop" number="1"/></ornaments></notations></note></measure></part></score-partwise>`
    const { doc } = await importMusicXml(xml)
    const [event] = bars(doc)[0]!.notes.track1!
    expect(event).toMatchObject({ pitch: 81, orn: { type: 'trill', upper: 81, line: true } })
    expect(bars(await back(doc))).toEqual(bars(doc))
  })
})

it('musicxml keeps a tie into both endings through gladmusic and playback', async () => {
  const { doc } = await importMusicXml(
    await readFile(new URL('./fixtures/musicxml/volta.musicxml', import.meta.url)),
  )
  const saved = parseMusicFile(serialize(doc))
  for (const score of [doc, saved, await back(saved)]) {
    expect(arrange(score).tracks[0]!.events.map((e) => e.start)).toEqual([0, 8])
    const xml = exportMusicXml(score).text
    expect(xml.match(/<tie type="stop"/g)).toHaveLength(2)
    expect(xml.match(/<tied type="stop"/g)).toHaveLength(2)
  }
})
