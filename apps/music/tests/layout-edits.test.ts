// SPDX-License-Identifier: Apache-2.0
// An edit lays out again only what it changed (docs/spec/music/editor.md, Long scores): after
// every edit the score must be the one a score never laid out before gives.
/// <reference types="node" />
import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import {
  applyMusicOps,
  checkScore,
  newScore,
  parseMusicFile,
  type MusicDoc,
} from '@gladoffice/music-core'
import { layoutScore } from '../src/full-score'
import { drawSystem } from '../src/notation'
import { scoreIssues } from '../src/score-read'

beforeAll(() => {
  HTMLCanvasElement.prototype.getContext = (() => ({
    font: '',
    measureText: (text: string) => ({
      width: 7 * text.length,
      actualBoundingBoxAscent: 8,
      actualBoundingBoxDescent: 2,
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: 7 * text.length,
      fontBoundingBoxAscent: 10,
      fontBoundingBoxDescent: 3,
    }),
  })) as unknown as HTMLCanvasElement['getContext']
})

const LIBRARY = '../../packages/music-library/library/pieces/'
const SAMPLE = '../../fixtures/music/morning-light.gladmusic'
const PIECES: [name: string, file: string, accompaniment: boolean][] = [
  ['a song of the accompaniment', SAMPLE, true],
  ['its notes alone', SAMPLE, false],
  ['a sonata', `${LIBRARY}classical-beethoven-sonata-20.gladmusic`, true],
  ['a song with words', `${LIBRARY}classical-grandval-l-absence.gladmusic`, true],
  ['a duo', `${LIBRARY}classical-mozart-two-piano-sonata-k448-1.gladmusic`, true],
]

/** mulberry32 */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

function someOp(doc: MusicDoc, random: () => number): Record<string, unknown> {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!
  const section = pick(doc.sections)
  const at = { section: section.id, bar: 1 + Math.floor(random() * section.bars.length) }
  const track = pick(doc.tracks.filter((t) => t.kind === 'notes')).id
  const note = { ...at, note: 1 + Math.floor(random() * 4), track }
  return pick<() => Record<string, unknown>>([
    () => ({ op: 'transpose', ...at, toBar: at.bar, track, steps: pick([-9, -1, 1, 9]) }),
    () => ({ op: 'transpose', ...at, toBar: at.bar, track, semitones: pick([-1, 1]) }),
    () => ({ op: 'deleteNote', ...note }),
    () => ({ op: 'setNote', ...note, pitch: 48 + Math.floor(random() * 36) }),
    () => ({ op: 'setExpression', ...note, dyn: pick(['p', 'ff', null]) }),
    () => ({ op: 'setExpression', ...note, hairpin: pick(['cresc', 'dim', 'end', null]) }),
    () => ({ op: 'setExpression', ...note, ottava: pick(['8va', '8vb', 'end', null]) }),
    () => ({ op: 'setExpression', ...note, slur: pick([{ start: [1] }, { end: [1] }, null]) }),
    // joined letters: a syllable's look depends on its neighbours', in other bars too
    () => ({
      op: 'setLyric',
      ...note,
      ...(doc.lyrics ? {} : { lang: 'ar' }),
      text: pick(['سلام', 'بي', 'la', null]),
      syllabic: pick(['begin', 'middle', 'end', 'single']),
    }),
    () => ({ op: 'setBar', ...at, key: pick(['E major', 'Bb major', 'C minor', null]) }),
    () => ({ op: 'setBar', ...at, timeSig: pick([[3, 4], [4, 4], null]) }),
    () => ({ op: 'setBar', ...at, tempo: pick([60, 140, null]) }),
    () => ({ op: 'setBar', ...at, repeatStart: random() < 0.5 }),
    () => ({ op: 'addBar', section: at.section, at: at.bar }),
    () => ({ op: 'deleteBar', ...at }),
    () => ({ op: 'duplicateBar', ...at }),
    () => ({ op: 'setTrackClef', track, clef: pick(['treble', 'bass', 'alto', null]), ...at }),
    () => ({ op: 'setTrackTranspose', track, semitones: pick([-2, -12, null]) }),
    () => ({ op: 'setTrackInstrument', track, preset: pick(['flute', 'snareDrum', 'piano']) }),
    () => ({ op: 'setTrackTab', track, strings: pick(['guitar', null, null]) }),
    () => ({ op: 'setGlobal', key: pick(['G major', 'F minor', 'A major']) }),
  ])()
}

/** A drawing without VexFlow's running numbers. */
function drawing(spec: Parameters<typeof drawSystem>[1]): string {
  const target = document.createElement('div')
  drawSystem(target, spec)
  return target.innerHTML.replace(/\bid="[^"]*"/g, '')
}

describe('an edited score is laid out as a score never laid out before', () => {
  it.each(PIECES)(
    '%s, over a hundred seeded edits with undo',
    (_name, file, accompaniment) => {
      const random = seeded(20270101)
      let doc = parseMusicFile(readFileSync(file))
      const undo: { doc: MusicDoc; text: string }[] = []
      let edits = 0
      for (let tries = 0; edits < 100 && tries < 1000; tries++) {
        if (undo.length && random() < 0.15) {
          // an undone score is the one that was there, and no later edit has written into it
          const was = undo.pop()!
          expect(JSON.stringify(was.doc)).toBe(was.text)
          doc = was.doc
        } else {
          const result = applyMusicOps(doc, [someOp(doc, random)])
          if ('failure' in result) continue
          undo.push({ doc, text: JSON.stringify(doc) })
          doc = result.doc
        }
        edits++
        const width = random() < 0.1 ? 700 : 1100
        const edited = layoutScore(doc, width, accompaniment)
        const fresh = layoutScore(structuredClone(doc), width, accompaniment)
        expect(edited.map((s) => JSON.stringify(s.spec))).toEqual(
          fresh.map((s) => JSON.stringify(s.spec)),
        )
        expect(edited.map((s) => s.key)).toEqual(fresh.map((s) => s.key))
        expect(scoreIssues(doc)).toEqual(checkScore(structuredClone(doc)))
        if (edits % 10 === 0) {
          const i = Math.floor(random() * edited.length)
          expect(drawing(edited[i]!.spec)).toBe(drawing(fresh[i]!.spec))
        }
      }
      expect(edits).toBe(100)
    },
    120_000,
  )

  it('an edit checks the notes of the bars it changed, and of no other', () => {
    const doc = parseMusicFile(readFileSync(SAMPLE))
    scoreIssues(doc)
    const at = { section: doc.sections[0]!.id, bar: 1 }
    const result = applyMusicOps(doc, [{ op: 'setBar', ...at, tempo: 61 }])
    if ('failure' in result) throw new Error(result.failure.error)
    const read = new Set<number>()
    result.doc.sections
      .flatMap((section) => section.bars)
      .forEach((bar, index) => {
        const { notes } = bar
        Object.defineProperty(bar, 'notes', { get: () => (read.add(index), notes) })
      })
    scoreIssues(result.doc)
    expect([...read]).toEqual([0])
  })

  it('a bar is as wide as its words are drawn, when only the next bar changes how they join', () => {
    const apply = (doc: MusicDoc, op: Record<string, unknown>) => {
      const result = applyMusicOps(doc, [op])
      if ('failure' in result) throw new Error(result.failure.error)
      return result.doc
    }
    const word = (bar: number, note: number, text: string, syllabic: string) => ({
      op: 'setLyric',
      section: 'a',
      track: 'melody',
      bar,
      note,
      text,
      syllabic,
    })
    let doc = newScore('words')
    doc.sections[0]!.id = doc.form[0] = 'a'
    for (const bar of [1, 2])
      doc = apply(doc, { op: 'setBarNotes', section: 'a', bar, notes: 'C4/4 D4/4 E4/4 C4/4' })
    doc = apply(doc, { ...word(1, 4, 'سلامسلامسلامب', 'begin'), lang: 'ar' })
    doc = apply(doc, word(2, 1, 'بي', 'end'))
    const width = (d: MusicDoc) => layoutScore(d, 1100, false)[0]!.spec.bars[0]!.width
    const joined = width(doc)
    const apart = apply(doc, word(2, 1, 'la', 'end'))
    expect(apart.sections[0]!.bars[0]).toBe(doc.sections[0]!.bars[0])
    expect(width(apart)).toBe(width(structuredClone(apart)))
    expect(width(apart)).not.toBe(joined)
  })
})
