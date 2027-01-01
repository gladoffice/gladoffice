// SPDX-License-Identifier: Apache-2.0
import { beforeAll, describe, expect, it } from 'vitest'
import {
  arrange,
  checkScore,
  copySelection,
  exportAbc,
  exportMidi,
  exportMusicXml,
  loadLateOps,
  newScore,
  parseMusicFile,
  scoreText,
  serializeText,
  trackTab,
  tuningOf,
  type MusicDoc,
} from '../src'
import { rejected, undoable } from './helpers'

beforeAll(loadLateOps)

const tab = (strings: string | number[] | null = 'guitar', capo?: number) => ({
  op: 'setTrackTab',
  track: 'melody',
  strings,
  ...(capo === undefined ? {} : { capo }),
})
const song = (notes: string, ...ops: object[]): MusicDoc =>
  undoable(newScore(), [
    { op: 'setGlobal', timeSig: [4, 4] },
    { op: 'setBarNotes', section: 'a', bar: 1, notes },
    tab(),
    ...ops,
  ])
/** `string:fret` of each pitch, `=` for a held one, `x` for one left out; a space between notes */
const frets = (doc: MusicDoc, bar = 1) => {
  const notes = trackTab(
    doc,
    doc.tracks.find((t) => t.id === 'melody'),
  )
  return doc.sections[0]!.bars[bar - 1]!.notes.melody!.flatMap((e) => {
    const on = notes.get(e)
    if (!on) return []
    return [on.map((n) => (n.string ? `${n.string}:${n.fret}${n.tied ? '=' : ''}` : 'x')).join(',')]
  }).join(' ')
}
const strings = (note: number, list: number[] | null, more: object = {}) => ({
  op: 'setNote',
  section: 'a',
  bar: 1,
  note,
  strings: list,
  ...more,
})

describe('music tablature', () => {
  it('an open chord, a scale and a chord at the nut take the frets a player expects', () => {
    // E major, C major, A minor
    expect(frets(song('E2+B2+E3+G#3+B3+E4/2 C3+E3+G3+C4+E4/2'))).toBe(
      '6:0,5:2,4:2,3:1,2:0,1:0 5:3,4:2,3:0,2:1,1:0',
    )
    expect(frets(song('E4/8 F4/8 G4/8 A4/8 C4/8 B3/8 A3/8 E2/8'))).toBe(
      '1:0 1:1 1:3 1:5 2:1 2:0 3:2 6:0',
    )
    // the F barre chord, and two voices that share the strings
    expect(frets(song('F2+C3+F3+A3+C4+F4/1'))).toBe('6:1,5:3,4:3,3:2,2:1,1:1')
    expect(frets(song('E4/4 F4/4 G4/2 v2: C3/2 G3/2'))).toBe('1:0 1:1 1:3 5:3 3:0')
    // the same pitch in both voices is one string
    expect(frets(song('E4/1 v2: E4/1'))).toBe('1:0 1:0')
    // a grace note comes before the note, on the same string
    expect(frets(song('F4/8;acciaccatura G4/1'))).toBe('1:1 1:3')
  })

  it('a note no string reaches, and one string too few, are left out and named by the check', () => {
    const low = song('C2/2 E4/2')
    expect(frets(low)).toBe('x 1:0')
    expect(checkScore(low).filter((i) => i.code === 'tab-unplayable')).toMatchObject([
      { section: 'a', bar: 1, note: 1, track: 'melody', value: 36 },
    ])
    // seven notes: the lowest and the highest ones
    const wide = song('E2+G2+B2+E3+G3+B3+E4/1')
    expect(
      frets(wide)
        .split(',')
        .filter((n) => n === 'x'),
    ).toHaveLength(1)
    expect(frets(wide)).toMatch(/^6:0,.*1:0$/)
    // two notes of one string
    expect(frets(song('E2+F2/1'))).toBe('6:0,x')
  })

  it('a held note keeps its string and its number is not repeated', () => {
    const doc = song('E4/2~ E4/2', strings(1, [2]))
    expect(frets(doc)).toBe('2:5 2:5=')
    const over = undoable(doc, [
      { op: 'setBarNotes', section: 'a', bar: 1, notes: 'E4/1~;strings=3 | E4/2 E4/2' },
    ])
    expect(frets(over, 2)).toBe('3:9= 1:0')
    // a new note under a held one goes round its string
    expect(frets(song('E4/2.;strings=2 r/4 v2: r/4 C4/2.'))).toBe('2:5 3:5')
  })

  it('setNote chooses a string, and the rule goes round it', () => {
    const doc = song('E4/2 G3+B3/2', strings(1, [3]), strings(2, [4, 0]))
    expect(frets(doc)).toBe('3:9 4:5,2:0')
    expect(scoreText(doc)).toContain('E4/2;strings=3')
    // the choice moves with the note, and is passed over where it cannot be played
    const step = { op: 'setNote', section: 'a', bar: 1, note: 1 }
    expect(frets(undoable(doc, [{ ...step, pitch: 'F4' }]))).toMatch(/^3:10/)
    expect(frets(undoable(doc, [{ ...step, pitch: 'C3' }]))).toMatch(/^5:3/)
    const more = undoable(doc, [
      { op: 'setNote', section: 'a', bar: 1, note: 2, chord: ['B3', 'D4'] },
    ])
    expect(more.sections[0]!.bars[0]!.notes.melody![1]!.strings).toEqual([4, 0, 0])
    expect(frets(undoable(doc, [strings(1, null), strings(2, null)]))).toBe('1:0 3:0,2:0')
    expect(rejected(doc, [strings(1, [6], { pitch: 'F4' })]).error).toMatch(
      'strings 1, 2, 3, 4, 5 can',
    )
    expect(rejected(doc, [strings(2, [3])]).error).toMatch('one number per pitch')
    expect(rejected(undoable(doc, [tab(null)]), [strings(1, [2])]).error).toMatch('setTrackTab')
    expect(rejected(doc, [tab('banjo' as never)]).error).toMatch('guitarDropD')
    // what the tablature could not follow is refused: one string twice, a held note's string
    expect(rejected(doc, [strings(2, [4, 4])]).error).toMatch('two notes of one chord')
    const held = song('E4/2~ E4/2', strings(1, [2]))
    expect(rejected(held, [strings(2, [3])]).error).toMatch('tied from')
    // without tablature no choice is left behind
    const bare = undoable(doc, [tab(null)])
    expect(JSON.stringify(bare.sections)).not.toContain('"strings"')
    // a rest keeps nothing
    const rest = undoable(doc, [{ ...step, pitch: null }])
    expect(rest.sections[0]!.bars[0]!.notes.melody![0]!.strings).toBeUndefined()
  })

  it('the capo and the tuning move the frets, not the pitches', () => {
    const doc = song('F#4/2 D3/2')
    expect(frets(doc)).toBe('1:2 4:0')
    const capo = undoable(doc, [tab('guitar', 2)])
    expect(frets(capo)).toBe('1:0 5:3')
    const heard = (d: MusicDoc) => arrange(d).tracks.map((t) => t.events)
    expect(heard(capo)).toEqual(heard(doc))
    const bass = undoable(doc, [tab('bass')])
    expect(bass.tracks[0]!.tab).toEqual({ strings: [43, 38, 33, 28] })
    expect(tuningOf(bass.tracks[0]!.tab!.strings)).toBe('bass')
    // a ukulele's fourth string is higher than its third
    expect(frets(undoable(doc, [tab('ukulele'), { ...strings(1, null), pitch: 'G4' }]))).toBe(
      '4:0 x',
    )
    expect(tuningOf([64, 59, 55, 50, 45, 39])).toBeUndefined()
    expect(rejected(doc, [{ ...tab(), track: 'pad' }]).reason).toBe('op_rejected')
    expect(rejected(doc, [tab([64, 59])]).reason).toBe('op_rejected')
  })

  it('a track that gets a drum voice shows no tablature until it has another sound', () => {
    const doc = song('E4/1', strings(1, [2]))
    const drum = structuredClone(doc)
    drum.tracks.find((t) => t.id === 'melody')!.instrument.preset = 'snare'
    expect(frets(drum)).toBe('')
    expect(exportMusicXml(drum).text).not.toContain('<sign>TAB</sign>')
    expect(exportMidi(drum).report.map((r) => r.what)).not.toContain('tablature')
    expect(rejected(drum, [strings(1, [1])]).error).toMatch('no tablature')
    expect(frets(parseMusicFile(serializeText(doc)))).toBe('2:5')
  })

  it('tablature makes a 2.2 file and goes through text and clipboard', () => {
    const doc = song('E4/2;strings=2 r/2')
    const file = JSON.parse(serializeText(doc))
    expect(file.minor).toBe(2)
    expect(serializeText(parseMusicFile(serializeText(doc)))).toBe(serializeText(doc))
    const plain = undoable(doc, [tab(null), { ...strings(1, null), strings: undefined }])
    expect(plain.tracks[0]!.tab).toBeUndefined()
    const bad = {
      ...file,
      tracks: file.tracks.map((t: object) => ({ ...t, tab: { strings: [1] } })),
    }
    expect(() => parseMusicFile(JSON.stringify(bad))).toThrow()
    expect(() => parseMusicFile(serializeText(doc).replace('strings=2', 'strings=2,1'))).toThrow(
      'one number per pitch',
    )
    const clip = copySelection(doc, { kind: 'notes', section: 'a', bar: 1, track: 'melody' })
    const pasted = undoable(doc, [{ op: 'paste', section: 'a', bar: 2, track: 'melody', clip }])
    expect(frets(pasted, 2)).toBe('2:5')
    for (const { report } of [exportMidi(doc), exportAbc(doc)])
      expect(report).toContainEqual(expect.objectContaining({ what: 'tablature' }))
  })
})
