// SPDX-License-Identifier: Apache-2.0
// The spelling a note was written with, through MusicXML and ABC (docs/spec/music/interchange.md,
// MusicXML export; format-ops.md, Event strings).
import { describe, expect, it } from 'vitest'
import { exportAbc, importAbc } from '../src/interchange/abc'
import { exportMusicXml, importMusicXml } from '../src/interchange/musicxml'
import { eventPitches, type MusicDoc } from '../src/model'

type Written = [step: string, alter: number, octave: number]
/** One bar of quarters in two flats that call themselves major; a second one in `chord` joins the first. */
const xml = (notes: Written[], chord: Written[] = [], transpose = '') => {
  const note = ([step, alter, octave]: Written, member = '') =>
    `<note>${member}<pitch><step>${step}</step><alter>${alter}</alter><octave>${octave}</octave></pitch><duration>1</duration><type>quarter</type></note>`
  return `<?xml version="1.0"?><score-partwise version="4.0"><part-list><score-part id="P1"><part-name>A</part-name></score-part></part-list><part id="P1"><measure number="1"><attributes><divisions>1</divisions><key><fifths>-2</fifths><mode>major</mode></key><time><beats>4</beats><beat-type>4</beat-type></time>${transpose}</attributes>${notes
    .map((n, i) => note(n) + (i ? '' : chord.map((c) => note(c, '<chord/>')).join('')))
    .join('')}</measure></part></score-partwise>`
}
const events = (doc: MusicDoc) => Object.values(doc.sections[0]!.bars[0]!.notes)[0]!
const names = (text: string) =>
  [
    ...text.matchAll(/<step>(\w)<\/step>\s*(?:<alter>(-?\d+)<\/alter>\s*)?<octave>(\d)<\/octave>/g),
  ].map((m) => [m[1], Number(m[2] ?? 0), Number(m[3])])

describe('a written spelling through MusicXML and ABC', () => {
  it('MusicXML keeps letters and accidentals that are not the key’s', async () => {
    const notes: Written[] = [
      ['G', 0, 4],
      ['F', 1, 4],
      ['G', -1, 4],
      ['C', -1, 5],
    ]
    const chord: Written[] = [
      ['C', 1, 5],
      ['F', 1, 5],
    ]
    const { doc } = await importMusicXml(xml(notes, chord), { defaultMix: false })
    expect(events(doc).map(eventPitches)).toEqual([[67, 73, 78], [66], [66], [71]])
    // G flat is B flat major's own name for the pitch
    expect(events(doc).map((e) => e.spelled)).toEqual([['C#5', 'F#5'], ['F#4'], undefined, ['Cb5']])
    const out = exportMusicXml(doc).text
    expect(names(out)).toEqual([notes[0], ...chord, ...notes.slice(1)])
    expect((await importMusicXml(out, { defaultMix: false })).doc.sections).toEqual(doc.sections)
  })

  it('a part an octave off keeps them too; one at another interval gives them as they sound', async () => {
    const notes: Written[] = [
      ['F', 1, 4],
      ['G', 0, 4],
      ['A', 1, 4],
      ['B', 0, 4],
    ]
    const at = async (chromatic: number, octaves: number) => {
      const transpose = `<transpose><chromatic>${chromatic}</chromatic><octave-change>${octaves}</octave-change></transpose>`
      return (await importMusicXml(xml(notes, [], transpose), { defaultMix: false })).doc
    }
    const guitar = events(await at(0, -1))
    expect(guitar.map((e) => e.pitch)).toEqual([54, 55, 58, 59])
    expect(guitar.map((e) => e.spelled)).toEqual([['F#3'], undefined, ['A#3'], undefined])
    const clarinet = await at(-2, 0)
    expect(events(clarinet).map((e) => e.pitch)).toEqual([64, 65, 68, 69])
    expect(events(clarinet).map((e) => e.spelled)).toEqual([
      undefined,
      undefined,
      ['G#4'],
      undefined,
    ])
    const back = await importMusicXml(exportMusicXml(clarinet).text, { defaultMix: false })
    expect(events(back.doc).map((e) => e.pitch)).toEqual([64, 65, 68, 69])
    expect(events(back.doc).map((e) => e.spelled)).toEqual([
      undefined,
      undefined,
      ['G#4'],
      undefined,
    ])
  })

  it('ABC keeps them, and a tied note its letter', () => {
    const { doc } = importAbc('X:1\nT:Air\nM:4/4\nL:1/4\nK:Bb\n[G^c] ^F _G ^F-|F G2 _c|]\n')
    const bars = doc.sections[0]!.bars.map((b) => Object.values(b.notes)[0]!)
    expect(bars[0]!.map(eventPitches)).toEqual([[67, 73], [66], [66], [66]])
    expect(bars[0]!.map((e) => e.spelled)).toEqual([['C#5'], ['F#4'], undefined, ['F#4']])
    expect(bars[1]![0]).toMatchObject({ pitch: 66, spelled: ['F#4'] })
    expect(bars[1]!.at(-1)).toMatchObject({ pitch: 71, spelled: ['Cb5'] })
    const again = importAbc(exportAbc(doc).text).doc
    expect(again.sections.map((s) => s.bars)).toEqual(doc.sections.map((s) => s.bars))
  })

  it('ABC keeps them on grace notes and under an ornament, whose notes come from the letter', () => {
    const { doc } = importAbc('X:1\nT:Air\nM:4/4\nL:1/4\nK:Bb\n{^F}G {/[D^F]}G !trill!^F _G|]\n')
    const bar = events(doc)
    expect(bar.map((e) => e.spelled)).toEqual([
      ['F#4'],
      undefined,
      ['F#4'],
      undefined,
      ['F#4'],
      undefined,
    ])
    expect(bar[4]!.orn).toEqual({ type: 'trill', upper: 67 })
    const { text, report } = exportAbc(doc)
    expect(report.map((r) => r.what)).not.toContain('ornament accidental')
    expect(text).toMatch(/\{\^F\d*\}/)
    expect(events(importAbc(text).doc)).toEqual(bar)
  })
})
