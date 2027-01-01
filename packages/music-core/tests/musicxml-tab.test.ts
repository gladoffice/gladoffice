// SPDX-License-Identifier: Apache-2.0
// Tablature in MusicXML (docs/spec/music/interchange.md, MusicXML › Tablature).
import { beforeAll, describe, expect, it } from 'vitest'
import {
  exportMusicXml,
  importMusicXml,
  loadLateOps,
  newScore,
  trackTab,
  type MusicDoc,
} from '../src'
import { undoable } from './helpers'

beforeAll(loadLateOps)

const song = (notes: string, ...ops: object[]): MusicDoc =>
  undoable(newScore(), [
    ...['pad', 'arp', 'bass', 'kick', 'snare', 'hat'].flatMap((track) =>
      newScore().tracks.some((t) => t.id === track) ? [{ op: 'deleteTrack', track }] : [],
    ),
    { op: 'setGlobal', timeSig: [4, 4], key: 'C major' },
    { op: 'setBarNotes', section: 'a', bar: 1, notes },
    { op: 'setTrackTab', track: 'melody', strings: 'guitarDropD', capo: 1 },
    ...ops,
  ])
const back = async (doc: MusicDoc) => (await importMusicXml(exportMusicXml(doc).text)).doc
const events = (doc: MusicDoc) => doc.sections[0]!.bars[0]!.notes[doc.tracks[0]!.id]!
const frets = (doc: MusicDoc) => {
  const notes = trackTab(doc, doc.tracks[0])
  return events(doc)
    .map((e) => (notes.get(e) ?? []).map((n) => `${n.string}:${n.fret}`).join(','))
    .join(' ')
}

/** a part as MuseScore writes a guitar with linked tablature */
const linked = (tabNotes: string, technical = '') => {
  const note = (step: string, octave: number, more = '', staff = 1, notations = '', chord = '') =>
    `<note>${chord}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>2</duration><voice>${staff === 1 ? 1 : 5}</voice><type>half</type>${more}<staff>${staff}</staff>${notations}</note>`
  const on = (string: number, fret: number, more = '') =>
    `<notations><technical>${more}<string>${string}</string><fret>${fret}</fret></technical></notations>`
  return `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Guitar</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>TAB</sign><line>5</line></clef><staff-details number="2"><staff-lines>6</staff-lines>${[
    ['E', 2],
    ['A', 2],
    ['D', 3],
    ['G', 3],
    ['B', 3],
    ['E', 4],
  ]
    .map(
      ([step, octave], i) =>
        `<staff-tuning line="${i + 1}"><tuning-step>${step}</tuning-step><tuning-octave>${octave}</tuning-octave></staff-tuning>`,
    )
    .join(
      '',
    )}</staff-details></attributes>${note('E', 4)}${note('C', 4)}${note('G', 4, '', 1, '', '<chord/>')}<backup><duration>4</duration></backup><direction><direction-type><words>let ring</words></direction-type><staff>2</staff></direction>${
    tabNotes ||
    note('E', 4, '', 2, on(2, 5, technical)) +
      note('C', 4, '', 2, on(2, 1)) +
      note('G', 4, '', 2, on(1, 3), '<chord/>')
  }</measure></part></score-partwise>`
}

describe('MusicXML tablature', () => {
  it('writes a TAB staff with the tuning, the capo and a string and fret per note', () => {
    const { text, report } = exportMusicXml(song('F4+A4/2;p r/4 D#2/4'))
    expect(text).toContain('<staves>2</staves><clef><sign>G</sign><line>2</line></clef>')
    expect(text).toContain(
      '<clef number="2"><sign>TAB</sign><line>5</line></clef><staff-details number="2"><staff-lines>6</staff-lines><staff-tuning line="1"><tuning-step>D</tuning-step><tuning-octave>2</tuning-octave></staff-tuning>',
    )
    expect(text).toContain('</staff-tuning><capo>1</capo></staff-details>')
    expect(text).toContain('<technical><string>1</string><fret>4</fret></technical>')
    expect(text).toContain('<technical><string>6</string><fret>0</fret></technical>')
    // the marks stand on the notation only
    expect(text.match(/<dynamics/g)).toHaveLength(1)
    expect(report.map((r) => r.what)).not.toContain('tablature')
  })

  it('reads its own export back as one track with the same tablature', async () => {
    const doc = song(
      'E4/8;mf;(1 G4/8;1) C4+E4+G4/4~ C4+E4+G4/8;3:2/8 D4/8 E4/8 F4/8;acciaccatura G4/4 v2: C3/1',
      { op: 'setNote', section: 'a', bar: 1, note: 1, strings: [3] },
      { op: 'setTrackTranspose', track: 'melody', semitones: -12 },
    )
    const read = await back(doc)
    expect(read.tracks).toHaveLength(1)
    expect(read.tracks[0]).toMatchObject({
      name: 'Melody',
      tab: doc.tracks[0]!.tab,
      transpose: -12,
    })
    expect(read.tracks[0]!.part).toBeUndefined()
    expect(frets(read)).toBe(frets(doc))
    // only the string the rule would not choose is kept, and that of the note struck with it
    expect(events(read).map((e) => e.strings)).toEqual(
      events(doc).map((e) => e.strings ?? (e.voice === 2 ? [6] : undefined)),
    )
    expect(events(read).map((e) => e.extra)).toEqual(events(doc).map((e) => e.extra))
    expect(exportMusicXml(read).text).toContain('<capo>1</capo>')
  })

  it("a tab staff that repeats the notation's notes is its tablature", async () => {
    const { doc, report } = await importMusicXml(
      linked('', '<hammer-on type="start">H</hammer-on>'),
    )
    expect(doc.tracks.map((t) => [t.name, t.part, t.tab?.strings.join()])).toEqual([
      ['Guitar', undefined, '64,59,55,50,45,40'],
    ])
    expect(events(doc)).toHaveLength(2)
    expect(frets(doc)).toBe('2:5 2:1,1:3')
    expect(events(doc)[0]!.strings).toEqual([2])
    expect(events(doc)[1]!.strings).toBeUndefined()
    // what stood on the tablature alone is kept with the notation
    expect(events(doc)[0]!.extra?.[0]?.xml).toContain('hammer-on')
    expect(events(doc)[0]!.words).toEqual(['let ring'])
    expect(report.filter((r) => /string|fret|missing/.test(r.what))).toEqual([])
  })

  it('marks of the tab staff alone go to the notes, those with no place are reported', async () => {
    const bend = '<bend><bend-alter>2</bend-alter></bend>'
    let nth = 0
    const marked = linked('', bend)
      .replace(/<notations><technical>/g, (all) => {
        const type = ['start', 'stop'][nth++]
        return type
          ? `<notations><slide type="${type}" number="1"/><slur type="${type}" number="1"/><technical>`
          : all
      })
      .replace('<staff>2</staff><notations>', '<notehead>x</notehead><staff>2</staff><notations>')
      // the notation's first note has a technical mark of its own
      .replace(
        '<staff>1</staff></note>',
        '<staff>1</staff><notations><technical><fingering>1</fingering></technical></notations></note>',
      )
    const { doc, report } = await importMusicXml(marked)
    const [first, second] = events(doc)
    const kept = first!.extra!.map((x) => x.xml).join('')
    expect(kept).toContain('<bend-alter>2</bend-alter>')
    expect(kept).toContain('fingering')
    expect(kept).toContain('<slide')
    expect([first!.slur, second!.slur]).toEqual([{ start: [1] }, { end: [1] }])
    const dropped = report.filter((r) => r.kind === 'dropped').map((r) => r.what)
    expect(dropped).toEqual(['x notehead of the tablature'])

    // a bend of the note's own stays, the other one is said to be lost
    const own = await importMusicXml(
      marked.replace('<fingering>1</fingering>', '<bend><bend-alter>1</bend-alter></bend>'),
    )
    expect(
      events(own.doc)[0]!
        .extra!.map((x) => x.xml)
        .join(''),
    ).not.toContain('>2</bend-alter>')
    expect(own.report.map((r) => r.what)).toContain('bend of the tablature')
  })

  it('a gap both staves write moves the time on both', async () => {
    const gap = (staff: number) =>
      `<forward><duration>2</duration><staff>${staff}</staff></forward>`
    const slow =
      '<direction><direction-type><words>slow</words></direction-type><staff>2</staff></direction>'
    const fretted = (step: string, more = '') =>
      `<note>${more}<pitch><step>${step}</step><octave>4</octave></pitch><duration>2</duration><voice>5</voice><type>half</type><staff>2</staff></note>`
    const { doc } = await importMusicXml(
      linked(gap(2) + slow + fretted('C') + fretted('G', '<chord/>')).replace(
        /<note>.*?<\/note>/,
        gap(1),
      ),
    )
    expect(doc.tracks).toHaveLength(1)
    expect(events(doc).find((e) => e.pitch !== null)!.words).toEqual(['slow'])
  })

  it('a tab staff with notes of its own is a track with tablature', async () => {
    const other =
      '<note><pitch><step>A</step><octave>2</octave></pitch><duration>4</duration><voice>5</voice><type>whole</type><staff>2</staff><notations><technical><string>6</string><fret>5</fret></technical></notations></note>'
    const { doc } = await importMusicXml(linked(other))
    expect(doc.tracks.map((t) => [t.name, !!t.tab, t.clef])).toEqual([
      ['Guitar 1', false, undefined],
      ['Guitar 2', true, undefined],
    ])
    expect(doc.sections[0]!.bars[0]!.notes[doc.tracks[1]!.id]![0]!.strings).toEqual([6])
  })
})
