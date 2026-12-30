// SPDX-License-Identifier: Apache-2.0
// Every op ends with a score that opens (docs/spec/music/format-ops.md, Op catalog).
import { beforeAll, describe, expect, it } from 'vitest'
import { limitOps } from '../../../tools/testing/op-limits.mjs'
import {
  applyMusicOps,
  loadStretchRhythm,
  musicOpCatalogBody,
  newScore,
  parseMusicFile,
  serializeReadable,
  splitLyrics,
  type MusicDoc,
} from '../src'

const track = 'melody'
const at = { section: 'a', bar: 1, track }
const notes = { op: 'setBarNotes', ...at, notes: 'C4/4 D4/4 E4/4 F4/4' }
const pair = { op: 'setExpression', ...at, note: 3, trem: { marks: 2, pair: true } }

const apply = (doc: MusicDoc, ops: unknown[]) => {
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) throw new Error(`${result.failure.index}: ${result.failure.error}`)
  return result
}
const reopened = (doc: MusicDoc) => parseMusicFile(serializeReadable(doc))
const bar = (doc: MusicDoc) => doc.sections[0]!.bars[0]!.notes[track]!

beforeAll(() => loadStretchRhythm())

describe('every op ends with a score that opens', () => {
  // these need a file the host reads
  const hosted = ['importScore', 'transcribeAudio', 'detectTempo']
  const score = apply(newScore('Limits'), [
    notes,
    { op: 'setLyrics', ...at, lang: 'en', text: 'one two three four' },
  ]).doc
  // what an op needs beside its required fields, and the ops this score has nothing for
  const more: Record<string, Record<string, unknown>> = {
    transpose: { semitones: 1 },
    moveNotes: { semitones: 1 },
    reshapeNotes: { semitones: 1 },
    addNotesAt: { notes: [{ bar: 1, at: 0, pitch: 67, ticks: 48 }] },
    freezeTrack: { track: 'pad' },
    setSectionMix: { track, gainDb: 1 },
    setTrackPattern: { track: 'pad' },
    setReference: { name: 'a.wav', hash: 'a'.repeat(64), size: 1 },
  }
  const refused = ['removeTuplet', 'deleteSection', 'clearReference']
  const known = (name: string, schema: Record<string, unknown>): unknown =>
    ({
      section: 'a',
      sections: ['a'],
      track,
      tracks: [track],
      notes: schema.type === 'string' ? 'C4/4 D4/4 E4/4 F4/4' : undefined,
      form: ['a'],
      key: 'D major',
      symbol: 'Am7',
      pitch: 'C4',
      dur: '4',
      lang: 'en',
      version: schema.type === 'string' ? 'en' : undefined,
    })[name]
  const ops = musicOpCatalogBody().ops.filter((o) => !hosted.includes(o.op))

  it.each(ops.map((o) => [o.op, o.schema] as const))(
    '%s takes no value at or past a limit that the file does not',
    (name, schema) => {
      const list = limitOps(schema!, known, more[name])
      const taken = list.filter((op) => {
        const result = applyMusicOps(score, [op])
        if ('failure' in result) return false
        expect(() => reopened(result.doc), JSON.stringify(op).slice(0, 300)).not.toThrow()
        return true
      })
      expect(taken.includes(list[0]!), `${name} as it is meant`).toBe(!refused.includes(name))
    },
  )

  it('a pickup bar shorter than a 64th is refused', () => {
    const partial = (n: number) =>
      applyMusicOps(score, [{ op: 'setBar', section: 'a', bar: 1, partial: n }])
    expect(partial(2)).toHaveProperty('failure.reason')
    expect(partial(3)).not.toHaveProperty('failure')
  })

  it('a two-note tremolo with no second note is refused, by its own index', () => {
    const wrong = { ...pair, note: 4 }
    const result = applyMusicOps(newScore(), [notes, wrong, { op: 'setMeta', title: 'T' }])
    expect(result).toMatchObject({ failure: { index: 1, op: 'setExpression' } })
    // the note after it may come later in the batch
    const rest = { op: 'setNote', ...at, note: 4, pitch: null }
    const back = { op: 'setNote', ...at, note: 4, pitch: 'G4' }
    apply(apply(newScore(), [notes, rest]).doc, [pair, back])
  })

  it.each([
    { op: 'deleteNotes', note: 4, toNote: 4 },
    { op: 'deleteNote', note: 4 },
    { op: 'setNote', note: 4, pitch: null },
  ])('a two-note tremolo whose second note goes is a plain note, and is said ($op)', (op) => {
    const { doc, summary } = apply(newScore(), [notes, pair, { ...at, ...op }])
    expect(bar(reopened(doc))[2]).toMatchObject({ pitch: 64, dur: { base: 4 } })
    expect(bar(doc)[2]!.trem).toBeUndefined()
    expect(summary.at(-1)).toContain('note 3 is a plain note now')
  })

  it('a chord given another pitch keeps the velocity and tie of each pitch it keeps', () => {
    const { doc } = apply(newScore(), [{ ...notes, notes: 'C4/2 C4/2' }])
    Object.assign(bar(doc)[0]!, { chord: [64, 67], vel: 0.8, chordVel: [0.5, 0.6], tie: [60, 64] })
    const next = apply(doc, [{ op: 'setNote', ...at, note: 1, chord: ['E4'] }]).doc
    expect(bar(reopened(next))[0]).toMatchObject({ chord: [64], chordVel: [0.5] })
  })
})

describe('a line of lyrics without spaces', () => {
  const words = (doc: MusicDoc) =>
    doc.sections[0]!.bars.flatMap((b) => b.notes[track] ?? []).flatMap((e) =>
      (e.lyric ? [e.lyric].flat() : []).map((l) => l.text),
    )
  const line = '春眠不觉晓，处处闻啼鸟。夜来风雨声，花落知多少。'.repeat(2)
  const sing = (count: number) =>
    apply(newScore(), [
      ...Array.from({ length: count / 4 }, (_, b) => ({ ...notes, bar: b + 1 })),
      { op: 'setLyrics', ...at, lang: 'zh-Hans', version: 'zh', text: line },
    ]).doc

  it('is spread over the notes: one character each, or even parts when there are fewer notes', () => {
    expect(splitLyrics(line)).toHaveLength(40)
    expect(splitLyrics(line)[4]).toMatchObject({ text: '晓，' })
    for (const count of [8, 16]) {
      const got = words(reopened(sing(count)))
      expect(got.length).toBeLessThanOrEqual(count)
      expect(got.join('')).toBe(line)
    }
  })

  it('of up to 40 characters stays one word', () => {
    expect(splitLyrics('春'.repeat(40))).toHaveLength(1)
    expect(splitLyrics('x'.repeat(41))).toHaveLength(41)
  })
})
