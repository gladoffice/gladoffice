// SPDX-License-Identifier: Apache-2.0
// Lyrics entry (docs/spec/music.md, Lyrics entry): where the field goes and what it writes.
import { describe, expect, it } from 'vitest'
import { applyMusicOps, newScore, type Lyric, type MusicDoc } from '@gladoffice/music-core'
import { MusicController } from '../src/controller.svelte'
import {
  endLyric,
  lyricInput,
  lyricKey,
  lyricStart,
  pasteLyrics,
  type LyricField,
} from '../src/lyrics'

/**
 * Bar 1: C, rest, grace D, E, F tied into bar 2; bar 2: F (tied), G, A; bar 3: B.
 * The sung notes: 1:1, 1:4, 1:5, 2:2, 2:3, 3:1.
 */
function score(): MusicDoc {
  const doc = newScore()
  doc.tracks = doc.tracks.filter((t) => t.kind === 'notes')
  doc.sections[0]!.bars = [
    {
      notes: {
        melody: [
          { pitch: 60, dur: { base: 4 } },
          { pitch: null, dur: { base: 4 } },
          { pitch: 62, dur: { base: 8 }, grace: 'acciaccatura' },
          { pitch: 64, dur: { base: 4 } },
          { pitch: 65, dur: { base: 4 }, tie: true },
        ],
      },
    },
    {
      notes: {
        melody: [
          { pitch: 65, dur: { base: 4 } },
          { pitch: 67, dur: { base: 4 } },
          { pitch: 69, dur: { base: 2 } },
        ],
      },
    },
    { notes: { melody: [{ pitch: 71, dur: { base: 1 } }] } },
  ]
  // the field writes into the version the score shows (Lyric versions)
  doc.lyrics = { default: 'en', versions: { en: { lang: 'en' } } }
  return doc
}
const at = (bar: number, note: number) => ({ section: 'a', bar, note })
const field = (bar: number, note: number, verse = 1): LyricField => ({ at: at(bar, note), verse })
const run = (doc: MusicDoc, ops: unknown[]) => {
  const result = applyMusicOps(doc, ops)
  if ('failure' in result) throw new Error(result.failure.error)
  return result.doc
}
/** A note's syllable of the shown version ("en"), without its version. */
const lyric = (
  doc: MusicDoc,
  bar: number,
  note: number,
  verse = 1,
): Omit<Lyric, 'version'> | undefined => {
  const found = doc.sections[0]!.bars[bar - 1]!.notes.melody![note - 1]!.lyric?.find(
    (l) => l.version === 'en' && (l.verse ?? 1) === verse,
  )
  if (!found) return undefined
  const { version: _, ...rest } = found
  return rest
}

describe('lyrics entry', () => {
  it('music lyrics entry: space ends a word and moves to the next sung note, skipping rests, grace notes and tied notes', () => {
    let doc = score()
    expect(lyricKey({ key: ' ' })).toBe('space')
    expect(lyricKey({ key: ' ', shiftKey: true })).toBe('back')
    expect(lyricKey({ key: 'a' })).toBeUndefined()
    // the field opens at a sung note: from a rest or a grace note, at the next one
    expect(lyricStart(doc, 'melody', 1, at(1, 1))).toEqual(at(1, 1))
    expect(lyricStart(doc, 'melody', 1, at(1, 2))).toEqual(at(1, 4))
    expect(lyricStart(doc, 'melody', 1, at(1, 3))).toEqual(at(1, 4))
    expect(lyricStart(doc, 'melody', 1, at(2, 1))).toEqual(at(2, 2))
    expect(lyricStart(doc, 'melody', 1, undefined)).toEqual(at(1, 1))
    const step = endLyric(doc, 'melody', field(1, 1), 'Hel', 'space')
    expect(step.ops).toEqual([
      { op: 'setLyric', section: 'a', bar: 1, note: 1, track: 'melody', verse: 1, text: 'Hel' },
    ])
    expect(step.next).toEqual(field(1, 4))
    doc = run(doc, step.ops)
    expect(lyric(doc, 1, 1)).toEqual({ text: 'Hel' })
    expect(endLyric(doc, 'melody', field(1, 5), 'lo', 'space').next).toEqual(field(2, 2))
    // Shift+Space goes back; past the last sung note the field stays on it
    expect(endLyric(doc, 'melody', field(1, 4), '', 'back').next).toEqual(field(1, 1))
    expect(endLyric(doc, 'melody', field(1, 1), '', 'back').next).toEqual(field(1, 1))
    expect(endLyric(doc, 'melody', field(3, 1), 'end', 'space').next).toEqual(field(3, 1))
    // a track without sung notes has nowhere to start
    const empty = newScore()
    empty.sections[0]!.bars = [{ notes: { melody: [{ pitch: null, dur: { base: 1 } }] } }]
    expect(lyricStart(empty, 'melody', 1, undefined)).toBeUndefined()
  })

  it('music lyrics entry: hyphens make begin, middle and end syllables', () => {
    let doc = score()
    expect(lyricKey({ key: '-' })).toBe('hyphen')
    let step = endLyric(doc, 'melody', field(1, 1), 'Hal', 'hyphen')
    expect(step.next).toEqual(field(1, 4))
    doc = run(doc, step.ops)
    step = endLyric(doc, 'melody', step.next!, 'le', 'hyphen')
    doc = run(doc, step.ops)
    step = endLyric(doc, 'melody', step.next!, 'lu', 'space')
    doc = run(doc, step.ops)
    step = endLyric(doc, 'melody', step.next!, 'jah', 'space')
    doc = run(doc, step.ops)
    expect(lyric(doc, 1, 1)).toEqual({ text: 'Hal', syllabic: 'begin' })
    expect(lyric(doc, 1, 4)).toEqual({ text: 'le', syllabic: 'middle' })
    expect(lyric(doc, 1, 5)).toEqual({ text: 'lu', syllabic: 'end' })
    expect(lyric(doc, 2, 2)).toEqual({ text: 'jah' })
    // a syllable written over one with a hyphen keeps it when the field is left
    step = endLyric(doc, 'melody', field(1, 1), 'Hel', 'leave')
    expect(step.next).toBeNull()
    expect(lyric(run(doc, step.ops), 1, 1)).toEqual({ text: 'Hel', syllabic: 'begin' })
    // a hyphen at the start of an empty field marks the syllable before and moves on
    step = endLyric(doc, 'melody', field(2, 3), '', 'hyphen')
    expect(step.next).toEqual(field(3, 1))
    doc = run(doc, step.ops)
    expect(lyric(doc, 2, 2)).toEqual({ text: 'jah', syllabic: 'begin' })
    expect(lyric(doc, 2, 3)).toBeUndefined()
  })

  it("music lyrics a hyphen on an empty field after a word's last syllable makes it middle", () => {
    let doc = score()
    let step = endLyric(doc, 'melody', field(1, 1), 'hel', 'hyphen')
    doc = run(doc, step.ops)
    step = endLyric(doc, 'melody', step.next!, 'lo', 'space')
    doc = run(doc, step.ops)
    expect(lyric(doc, 1, 4)).toEqual({ text: 'lo', syllabic: 'end' })
    // the word goes on: a hyphen on the empty field after it reopens "lo" as a middle
    step = endLyric(doc, 'melody', step.next!, '', 'hyphen')
    doc = run(doc, step.ops)
    expect(lyric(doc, 1, 1)).toEqual({ text: 'hel', syllabic: 'begin' })
    expect(lyric(doc, 1, 4)).toEqual({ text: 'lo', syllabic: 'middle' })
    step = endLyric(doc, 'melody', step.next!, 'world', 'space')
    doc = run(doc, step.ops)
    expect(lyric(doc, 2, 2)).toEqual({ text: 'world', syllabic: 'end' })
  })

  it('music lyrics entry: underscore holds the syllable over the next note', () => {
    let doc = score()
    expect(lyricKey({ key: '_', shiftKey: true })).toBe('underscore')
    let step = endLyric(doc, 'melody', field(1, 1), 'Ah', 'underscore')
    expect(step.next).toEqual(field(1, 5))
    doc = run(doc, step.ops)
    expect(lyric(doc, 1, 1)).toEqual({ text: 'Ah', extend: true })
    // an underscore at the start of an empty field holds the syllable before one more note
    doc = run(doc, endLyric(doc, 'melody', field(2, 2), 'Oh', 'space').ops)
    step = endLyric(doc, 'melody', field(2, 3), '', 'underscore')
    expect(step.next).toEqual(field(3, 1))
    doc = run(doc, step.ops)
    expect(lyric(doc, 2, 2)).toEqual({ text: 'Oh', extend: true })
  })

  it("music lyrics entry: tab goes to the next bar's first sung note, shift+tab to the previous bar's", () => {
    const doc = score()
    expect(lyricKey({ key: 'Tab' })).toBe('nextBar')
    expect(lyricKey({ key: 'Tab', shiftKey: true })).toBe('previousBar')
    const step = endLyric(doc, 'melody', field(1, 1), 'one', 'nextBar')
    expect(step.ops).toHaveLength(1)
    // bar 2 starts with the end of a tie: its first sung note is the second
    expect(step.next).toEqual(field(2, 2))
    expect(endLyric(doc, 'melody', field(2, 3), '', 'previousBar').next).toEqual(field(1, 1))
    expect(endLyric(doc, 'melody', field(1, 4), '', 'previousBar').next).toEqual(field(1, 4))
    expect(endLyric(doc, 'melody', field(3, 1), '', 'nextBar').next).toEqual(field(3, 1))
  })

  it('music lyrics entry: an empty field removes the syllable and an unchanged one writes nothing', () => {
    let doc = run(score(), [
      { op: 'setLyric', section: 'a', bar: 1, note: 1, track: 'melody', text: 'la' },
    ])
    expect(endLyric(doc, 'melody', field(1, 1), 'la', 'space').ops).toEqual([])
    expect(endLyric(doc, 'melody', field(1, 1), 'la', 'leave').ops).toEqual([])
    const step = endLyric(doc, 'melody', field(1, 1), '  ', 'space')
    expect(step.ops).toEqual([
      { op: 'setLyric', section: 'a', bar: 1, note: 1, track: 'melody', verse: 1, text: null },
    ])
    doc = run(doc, step.ops)
    expect(lyric(doc, 1, 1)).toBeUndefined()
    // nothing to remove: nothing written
    expect(endLyric(doc, 'melody', field(1, 1), '', 'space').ops).toEqual([])
    // a syllable keeps at most 40 characters: a longer text goes over the notes, none of it cut
    const long = endLyric(doc, 'melody', field(1, 1), 'x'.repeat(50), 'leave')
    const texts = long.ops.map((op) => (op as { text: string }).text)
    expect(texts.join('')).toBe('x'.repeat(50))
    expect(Math.max(...texts.map((text) => text.length))).toBeLessThanOrEqual(40)
  })

  it('music lyrics entry: a pasted phrase fills the following notes in one step', () => {
    expect(lyricInput('Hel')).toBeNull()
    expect(lyricInput('Hel-')).toEqual({ text: 'Hel', end: 'hyphen' })
    expect(lyricInput('lo ')).toEqual({ text: 'lo', end: 'space' })
    expect(lyricInput('Ah_')).toEqual({ text: 'Ah', end: 'underscore' })
    expect(lyricInput('Twin-kle twin-kle')).toEqual({ phrase: 'Twin-kle twin-kle' })
    const controller = new MusicController(score())
    const step = pasteLyrics(controller.doc, 'melody', field(1, 1), 'Twin-kle twin-kle')
    expect(step.next).toEqual(field(2, 3))
    expect('failure' in controller.apply(step.ops)).toBe(false)
    const doc = controller.doc
    expect(lyric(doc, 1, 1)).toEqual({ text: 'Twin', syllabic: 'begin' })
    expect(lyric(doc, 1, 4)).toEqual({ text: 'kle', syllabic: 'end' })
    expect(lyric(doc, 1, 5)).toEqual({ text: 'twin', syllabic: 'begin' })
    expect(lyric(doc, 2, 2)).toEqual({ text: 'kle', syllabic: 'end' })
    controller.undo()
    expect(lyric(controller.doc, 1, 1)).toBeUndefined()
    expect(lyric(controller.doc, 2, 2)).toBeUndefined()
    // more syllables than notes: what fits is written, the field stays on the last note
    const long = pasteLyrics(score(), 'melody', field(2, 3), 'a b c d')
    expect(long.ops).toHaveLength(2)
    expect(long.next).toEqual(field(3, 1))
    expect(long.cut).toBe(true)
    expect(pasteLyrics(score(), 'melody', field(2, 3), 'a b').cut).toBe(false)
    // a held note past the last one loses no word
    expect(pasteLyrics(score(), 'melody', field(2, 3), 'a b__').cut).toBe(false)
  })

  it('music lyrics entry: the keys that pick an input method candidate neither end nor move', () => {
    expect(lyricKey({ key: 'Enter', isComposing: true })).toBeUndefined()
    expect(lyricKey({ key: ' ', isComposing: true })).toBeUndefined()
    // Safari sends the commit key after compositionend: not composing, keyCode 229
    expect(lyricKey({ key: 'Enter', isComposing: false, keyCode: 229 })).toBeUndefined()
    expect(lyricKey({ key: ' ', isComposing: false, keyCode: 229 })).toBeUndefined()
    expect(lyricKey({ key: 'Enter', keyCode: 13 })).toBe('leave')
  })

  it('music lyrics entry: verses move with the arrow keys', () => {
    let doc = score()
    expect(lyricKey({ key: 'ArrowDown' })).toBe('verseDown')
    expect(lyricKey({ key: 'ArrowUp' })).toBe('verseUp')
    expect(lyricKey({ key: 'Enter' })).toBe('leave')
    expect(lyricKey({ key: 'Escape' })).toBe('leave')
    let step = endLyric(doc, 'melody', field(1, 1), 'one', 'verseDown')
    expect(step.next).toEqual(field(1, 1, 2))
    doc = run(doc, step.ops)
    step = endLyric(doc, 'melody', step.next!, 'two', 'verseUp')
    expect(step.next).toEqual(field(1, 1, 1))
    doc = run(doc, step.ops)
    expect(lyric(doc, 1, 1, 1)).toEqual({ text: 'one' })
    expect(lyric(doc, 1, 1, 2)).toEqual({ text: 'two', verse: 2 })
    expect(endLyric(doc, 'melody', field(1, 1, 1), 'one', 'verseUp').next).toEqual(field(1, 1, 1))
    expect(endLyric(doc, 'melody', field(1, 1, 8), '', 'verseDown').next).toEqual(field(1, 1, 8))
    // an empty new verse is not stored
    expect(endLyric(doc, 'melody', field(1, 1, 5), '', 'verseDown').ops).toEqual([])
  })

  it('music lyrics entry: a line without spaces, typed or pasted, is spread over the notes', () => {
    const line = '春眠不觉晓处处闻啼鸟夜来风雨声花落知多少'.repeat(3)
    const typed = endLyric(score(), 'melody', field(1, 1), line, 'leave')
    expect(typed.next).toBeNull()
    expect(pasteLyrics(score(), 'melody', field(1, 1), line).ops).toEqual(typed.ops)
    // the six sung notes hold it all
    expect(typed.ops).toHaveLength(6)
    const doc = run(score(), typed.ops)
    const said = [field(1, 1), field(1, 4), field(1, 5), field(2, 2), field(2, 3), field(3, 1)]
    expect(said.map((f) => lyric(doc, f.at.bar, f.at.note)?.text).join('')).toBe(line)
  })

  it('music lyrics entry: a hyphen splits an Arabic or Hebrew word, and the text is stored as typed', () => {
    let doc = score()
    let step = endLyric(doc, 'melody', field(1, 1), 'س', 'hyphen')
    doc = run(doc, step.ops)
    step = endLyric(doc, 'melody', step.next!, 'نة', 'space')
    doc = run(doc, step.ops)
    // no tatweels added: the score adds them when it draws
    expect(lyric(doc, 1, 1)).toEqual({ text: 'س', syllabic: 'begin' })
    expect(lyric(doc, 1, 4)).toEqual({ text: 'نة', syllabic: 'end' })
    doc = run(doc, endLyric(doc, 'melody', field(1, 5), 'הו', 'hyphen').ops)
    expect(lyric(doc, 1, 5)).toEqual({ text: 'הו', syllabic: 'begin' })
    // a syllable with a typed tatweel keeps it, and leaving it unchanged writes nothing
    doc = run(doc, endLyric(doc, 'melody', field(2, 2, 3), 'جـ', 'space').ops)
    expect(lyric(doc, 2, 2, 3)).toEqual({ text: 'جـ', verse: 3 })
    expect(endLyric(doc, 'melody', field(2, 2, 3), 'جـ', 'leave').ops).toEqual([])
    // a stored syllable with spaces around it, opened and left: nothing written
    doc = run(doc, [
      { op: 'setLyric', section: 'a', bar: 2, note: 3, track: 'melody', verse: 3, text: ' سـ ' },
    ])
    expect(endLyric(doc, 'melody', field(2, 3, 3), ' سـ ', 'leave').ops).toEqual([])
    doc = run(doc, pasteLyrics(doc, 'melody', field(2, 2, 2), 'حل-وة يا').ops)
    expect(lyric(doc, 2, 2, 2)).toEqual({ text: 'حل', verse: 2, syllabic: 'begin' })
    expect(lyric(doc, 2, 3, 2)).toEqual({ text: 'وة', verse: 2, syllabic: 'end' })
    expect(lyric(doc, 3, 1, 2)).toEqual({ text: 'يا', verse: 2 })
  })
})
