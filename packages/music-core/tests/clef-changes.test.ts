// SPDX-License-Identifier: Apache-2.0
import { beforeAll, describe, expect, it } from 'vitest'
import {
  clefChangeAt,
  copySelection,
  exportAbc,
  exportMidi,
  exportMusicXml,
  importAbc,
  importMusicXml,
  loadLateOps,
  newScore,
  trackClef,
  parseClip,
  parseMusicFile,
  readMusicFile,
  scoreText,
  serializeText,
  type MusicDoc,
} from '../src'
import { rejected, undoable } from './helpers'

beforeAll(loadLateOps)

const from = (bar: number, clef: string | null, section = 'a', track = 'melody') => ({
  op: 'setTrackClef',
  track,
  clef,
  section,
  bar,
})
/** four bars of a whole note each */
const song = (ops: object[] = []): MusicDoc =>
  undoable(newScore(), [
    { op: 'setGlobal', timeSig: [4, 4] },
    { op: 'setBarNotes', section: 'a', bar: 1, notes: 'C5/1 | D5/1 | E5/1 | F5/1' },
    ...ops,
  ])
/** what each bar of the melody is read in, section by section; "-": the track's own clef */
const read = (doc: MusicDoc, track = 'melody') =>
  doc.sections
    .map((s) =>
      s.bars
        .map((_, i) => (clefChangeAt(doc, track, { section: s.id, bar: i + 1 }) ?? '-')[0])
        .join(''),
    )
    .join('|')
const stored = (doc: MusicDoc) =>
  doc.sections.flatMap((s) => s.bars.flatMap((b, i) => (b.clefs ? [[s.id, i + 1, b.clefs]] : [])))
const length = (doc: MusicDoc) => doc.sections[0]!.bars.length

describe('music clef changes', () => {
  it('setTrackClef changes the clef from a bar on, to the next change, and moves no note', () => {
    const plain = song()
    const doc = undoable(plain, [from(2, 'bass'), from(4, 'tenor')])
    expect(read(doc)).toBe('-bbt')
    expect(doc.sections[0]!.bars.map((b) => b.notes)).toEqual(
      plain.sections[0]!.bars.map((b) => b.notes),
    )
    expect(read(undoable(doc, [from(4, null)]))).toBe('-bbb')
    // taking the last one away gives the file from before
    expect(serializeText(undoable(doc, [from(4, null), from(2, null)]))).toBe(serializeText(plain))
    expect(scoreText(doc)).toContain('clef[melody]=bass')
    expect(
      rejected(doc, [{ op: 'setTrackClef', track: 'melody', clef: 'bass', bar: 2 }]).error,
    ).toMatch('section')
    expect(rejected(doc, [from(99, 'bass')]).reason).toBe('out_of_range')
    expect(rejected(doc, [from(1, 'bass', 'a', 'pad')]).reason).toBe('op_rejected')
  })

  it('a clef change holds into the next section, and bars keep theirs when others come and go', () => {
    const doc = song([
      { op: 'addSection', name: 'B', id: 'b', bars: 2 },
      from(2, 'bass'),
      from(4, 'alto'),
    ])
    expect(read(doc)).toMatch(/^-bba+\|aa$/)
    // the bar that brought the clef goes: the ones after it keep it
    expect(read(undoable(doc, [{ op: 'deleteBar', section: 'a', bar: 2 }]))).toMatch(/^-ba+\|aa$/)
    expect(read(undoable(doc, [{ op: 'addBar', section: 'a', at: 3 }]))).toMatch(/^-bbba+\|aa$/)
    expect(read(undoable(doc, [{ op: 'deleteSection', section: 'a' }]))).toBe('aa')
    // a copied bar is read as its source, the bar after it as before
    const copied = undoable(doc, [{ op: 'duplicateBar', section: 'a', bar: 1, toBar: 2 }])
    expect(read(copied).slice(0, 6)).toBe('-btbba')
    const twice = undoable(doc, [{ op: 'duplicateSection', section: 'a' }])
    expect(read(twice).replaceAll('t', '-').split('|')[1]).toBe(read(doc).split('|')[0])
    expect(read(twice).split('|')[2]).toBe('aa')
    // a copy inside one clef writes nothing
    expect(stored(undoable(doc, [{ op: 'duplicateBar', section: 'a', bar: 2 }]))).toHaveLength(2)
  })

  it('notes under a clef change do not choose the clef before it', () => {
    const doc = undoable(song(), [
      { op: 'setBarNotes', section: 'a', bar: 1, notes: 'C5/1 | D5/1 | C3/1 | D3/1' },
      from(3, 'bass'),
      { op: 'duplicateBar', section: 'a', bar: 3 },
    ])
    expect(trackClef(doc, 'melody')).toBe('treble')
    expect(read(doc).slice(0, 5)).toBe('--bbb')
    const again = importAbc(exportAbc(doc).text).doc
    expect(trackClef(again, 'melody')).toBe('treble')
  })

  it('split and joined bars, tuplets and voice 2 keep the clef', () => {
    const doc = song([
      { op: 'setBarNotes', section: 'a', bar: 2, notes: 'E5/8;3:2/8 D5/8 C5/8 B4/4 r/2 v2: G3/1' },
      from(2, 'bass'),
      from(3, 'tenor'),
    ])
    const doubled = undoable(doc, [{ op: 'stretchRhythm', section: 'a', factor: 2 }])
    expect(read(doubled).slice(0, 6)).toBe('--bbtt')
    expect(stored(doubled)).toHaveLength(2)
    const half = undoable(doubled, [{ op: 'stretchRhythm', section: 'a', factor: 0.5 }])
    expect(stored(half)).toEqual(stored(doc))
    // bars whose second one changes the clef are not joined
    const halved = undoable(doc, [
      { op: 'setBarNotes', section: 'a', bar: 2, notes: 'E5/1' },
      { op: 'stretchRhythm', section: 'a', factor: 0.5 },
    ])
    expect(read(halved).slice(0, 3)).toBe('-bt')
  })

  it('repeats and jumps read each bar in one clef, and a track takes its changes along', () => {
    const doc = song([
      { op: 'setBar', section: 'a', bar: 1, repeatStart: true },
      { op: 'setBar', section: 'a', bar: 2, repeatEnd: 2 },
      { op: 'setBar', section: 'a', bar: 4, jump: 'dc' },
      from(2, 'bass'),
    ])
    expect(read(doc).slice(0, 4)).toBe('-bbb')
    const two = undoable(doc, [{ op: 'duplicateTrack', track: 'melody', name: 'Two' }])
    const copy = two.tracks[1]!.id
    expect(read(two, copy)).toBe(read(doc))
    const gone = undoable(two, [{ op: 'deleteTrack', track: copy }])
    expect(serializeText(gone)).toBe(serializeText(doc))
  })

  it('copied bars bring a clef they were changed to', () => {
    const doc = song([from(3, 'bass'), { op: 'addSection', name: 'B', id: 'b', bars: 3 }])
    const clip = parseClip(
      JSON.stringify(copySelection(doc, { kind: 'bars', section: 'a', bar: 2, toBar: 3 })),
    )!
    const plain = song()
    const pasted = undoable(plain, [{ op: 'paste', section: 'a', bar: 1, clip }])
    expect(read(pasted).slice(0, 4)).toBe('-btt')
    const inserted = undoable(plain, [{ op: 'paste', section: 'a', bar: 2, clip, mode: 'insert' }])
    expect(read(inserted).slice(0, 5)).toBe('--btt')
    expect(length(inserted)).toBe(length(plain) + 2)
    // a score without changes copies as it did
    expect(
      JSON.stringify(copySelection(plain, { kind: 'bars', section: 'a', bar: 1 })),
    ).not.toContain('clefs')
  })

  it('a file has the clef changes as bar marks and is a 2.2 file only with one', () => {
    expect(serializeText(song())).not.toContain('"minor"')
    const text = serializeText(song([from(2, 'alto')]))
    expect(text).toContain('"minor": 2')
    expect(text).toContain('clef[melody]=alto')
    expect(() => parseMusicFile(text.replace('"minor": 2', '"minor": 1'))).toThrow(/clef change/)
    expect(() => parseMusicFile(text.replace('clef[melody]', 'clef[pad]'))).toThrow(/notes track/)
    expect(() => parseMusicFile(text.replace('=alto', '=soprano'))).toThrow(/not a bar mark/)
    // a clef of a later version is passed over
    const newer = text.replace('"minor": 2', '"minor": 3').replace('=alto', '=soprano')
    expect(stored(readMusicFile(newer).doc)).toEqual([])
  })

  it('MusicXML writes and reads clef changes, one inside a bar from the next bar', async () => {
    const doc = song([
      { op: 'addSection', name: 'B', id: 'b', bars: 1 },
      from(2, 'bass'),
      from(4, 'treble'),
    ])
    const { text } = exportMusicXml(doc)
    const melody = text.slice(text.indexOf('<part id="P1">'), text.indexOf('</part>'))
    expect(
      melody.match(/<measure number="\d+"[^>]*><attributes>[^/]*?<clef><sign>\w/g),
    ).toHaveLength(2)
    const again = (await importMusicXml(text)).doc
    expect(read(again, again.tracks[0]!.id)).toBe('-bbtt')

    const bar = (body: string) =>
      `<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>${body}<note><pitch><step>C</step><octave>5</octave></pitch><duration>2</duration><type>half</type></note>`
    const clef = (sign: string, line: number, extra = '') =>
      `<attributes><clef><sign>${sign}</sign><line>${line}</line>${extra}</clef></attributes>`
    const source = (bars: string[]) =>
      `<score-partwise version="4.0"><part-list><score-part id="P1"><part-name>Cello</part-name></score-part></part-list><part id="P1">${bars.map((b, i) => `<measure number="${i + 1}">${i ? '' : `<attributes><divisions>1</divisions><time><beats>4</beats><beat-type>4</beat-type></time><clef><sign>F</sign><line>4</line></clef></attributes>`}${b}</measure>`).join('')}</part></score-partwise>`
    // at the end of a bar it stands before the bar line, as other programs write it
    const end = await importMusicXml(
      source([bar('') + clef('C', 4), bar(''), clef('F', 4) + bar('')]),
    )
    const id = end.doc.tracks[0]!.id
    expect(read(end.doc, id)).toBe('-tb')
    expect(end.report.filter((r) => /clef/.test(r.what))).toEqual([])
    // inside: from the next bar, reported, and kept as written for the way back
    const inside = await importMusicXml(source([bar(clef('G', 2)) + clef('F', 4), bar('')]))
    expect(read(inside.doc, id)).toBe('-b')
    expect(inside.report.find((r) => /clef/.test(r.what))).toMatchObject({ kind: 'approximated' })
    const back = exportMusicXml(inside.doc).text
    expect(back.match(/<sign>\w/g)!.join()).toBe('<sign>F,<sign>G,<sign>F')
    // a clef no track can have stays as written, and the next one is written after it
    const octave = await importMusicXml(
      source([
        bar(''),
        clef('G', 2, '<clef-octave-change>-1</clef-octave-change>') + bar(''),
        clef('F', 4) + bar(''),
      ]),
    )
    expect(
      exportMusicXml(octave.doc)
        .text.match(/<sign>\w/g)!
        .join(),
    ).toBe('<sign>F,<sign>G,<sign>F')
    const signs = (d: MusicDoc) =>
      exportMusicXml(d)
        .text.match(/<sign>\w/g)!
        .join()
    const third = { op: 'stretchRhythm', section: 'a', bar: 3, toBar: 3, factor: 2 }
    const melody3 = octave.doc.sections[0]!.id
    expect(signs(undoable(octave.doc, [{ ...third, section: melody3 }]))).toBe(
      '<sign>F,<sign>G,<sign>F',
    )
    // a kept clef goes with the change it announced
    expect(signs(undoable(inside.doc, [from(2, null, inside.doc.sections[0]!.id, id)]))).toBe(
      '<sign>F',
    )
    // our own file keeps a change to the clef that holds anyway: later edits end at it
    const same = exportMusicXml(song([from(3, 'treble')])).text
    expect(stored((await importMusicXml(same)).doc)).toHaveLength(1)
    expect(exportMusicXml((await importMusicXml(back)).doc).text).toBe(back)
  })

  it('ABC writes and reads clef changes; MIDI says it leaves them out', () => {
    const doc = song([
      { op: 'addSection', name: 'B', id: 'b', bars: 1 },
      from(2, 'bass'),
      from(4, 'treble'),
    ])
    const { text } = exportAbc(doc)
    expect(text.match(/\[K:clef=\w+\]/g)).toEqual(['[K:clef=bass]', '[K:clef=treble]'])
    expect(read(importAbc(text).doc)).toBe('-bbt|t')
    // the first clef is the voice's, a later one no longer replaces it; one inside a bar waits
    const later = importAbc(
      'X:1\nM:4/4\nL:1/4\nK:C clef=alto\nc d e f|c d [K:clef=bass] e f|c d e f [K:clef=alto]|c d e f|\n',
    )
    expect(later.doc.tracks[0]!.clef).toBe('alto')
    expect(read(later.doc, later.doc.tracks[0]!.id)).toBe('--ba')
    expect(later.report.filter((r) => /clef/.test(r.what))).toHaveLength(1)
    const two = importAbc(
      'X:1\nM:4/4\nL:1/4\nK:C clef=treble\nC D [K:clef=bass] E F [K:clef=treble]|c d e f|\n',
    )
    expect(two.report.filter((r) => /clef/.test(r.what))).toHaveLength(1)
    const midi = exportMidi(doc).report
    expect(midi.filter((r) => r.what === 'clef changes')).toHaveLength(1)
  })
})
