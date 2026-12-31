// SPDX-License-Identifier: Apache-2.0
// The robot singer's phrases (docs/spec/music/singer.md, From the score to phrases).
import { describe, expect, it } from 'vitest'
import type { MusicDoc } from '../src'
import { arrange } from '../src/arrange'
import { phoneSeconds } from '../src/sing/phones'
import { sungPhrases } from '../src/sing/phrases'
import { loadDataFromDisk } from '../src/synth/data-disk'
import { song } from './sing-song'

loadDataFromDisk()

function phrases(doc: MusicDoc) {
  const arrangement = arrange(doc)
  const { track, events } = arrangement.tracks[0]!
  return sungPhrases(doc, arrangement, track, events)
}
/** each phrase as its notes' held vowels, `.` where the syllable goes on */
const vowels = (doc: MusicDoc) =>
  phrases(doc).map((p) => p.notes.map((n) => n.syllable?.held ?? '.').join(' '))
const notesOf = (doc: MusicDoc, bar = 0) => doc.sections[0]!.bars[bar]!.notes[doc.tracks[0]!.id]!

describe('sung phrases', () => {
  it('a syllable is held over the notes without words', () => {
    expect(vowels(song('C D E F', 'star _ _ so'))).toEqual(['AA . . O'])
  })

  it('the second time a bar is played it sings the second verse', () => {
    const doc = song('C D', 'one me', 'en', 'two _')
    doc.form = ['a', 'a', 'a']
    expect(vowels(doc)).toEqual(['AH IY', 'UW .', 'UW .'])
    // a refrain with one verse keeps its words
    const refrain = song('C D', 'one me')
    refrain.form = ['a', 'a']
    expect(vowels(refrain)).toEqual(['AH IY', 'AH IY'])
  })

  it('a second ending sings its own verse, though it plays once', () => {
    const doc = song('C D | E F | G A', 'one me go so we be')
    const [first, one, two] = doc.sections[0]!.bars
    first!.repeatStart = true
    one!.repeatEnd = 2
    one!.ending = [1]
    two!.ending = [2]
    for (const event of notesOf(doc, 2)) for (const lyric of event.lyric ?? []) lyric.verse = 2
    expect(vowels(doc).at(-1)).toBe('IY IY')
  })

  it('a lyric that is only a sign holds the syllable before it', () => {
    expect(vowels(song('C D E', 'さ ー く', 'ja'))).toEqual(['A . EU'])
    const doc = song('C D E', 'hap-py me')
    notesOf(doc)[1]!.lyric![0]!.text = '-'
    expect(vowels(doc)).toEqual(['AE . IY'])
  })

  it('a chord sings the same words in lines of their own', () => {
    const doc = song('C D', 'one me')
    notesOf(doc)[0]!.chord = [55]
    const [high, low, ...more] = phrases(doc)
    expect(more).toEqual([])
    expect(high!.notes.map((n) => n.midi)).toEqual([55, 50])
    expect(low!.notes.map((n) => [n.midi, n.syllable?.held])).toEqual([[48, 'AH']])
    expect(low!.start).toBe(high!.start)
  })

  it('a rest ends a phrase and a long phrase ends before a word', () => {
    expect(vowels(song('C D z E', 'one me go'))).toEqual(['AH IY', 'O'])
    // 24 quarters at 120 last 12 s; the word that begins after 8 s starts a phrase
    const words = Array.from({ length: 12 }, () => 'hap-py').join(' ')
    const long = phrases(song(Array(6).fill('C D E F').join('|'), words))
    expect(long.map((p) => p.notes.length)).toEqual([16, 8])
  })

  it('a phrase ends where a section with its own mix or a cut tail starts', () => {
    const doc = song('C D E F', 'one me go so')
    doc.sections.push({ ...structuredClone(doc.sections[0]!), id: 'b' })
    doc.form = ['a', 'b']
    expect(phrases(doc)).toHaveLength(1)
    doc.sections[1]!.mix = { [doc.tracks[0]!.id]: { gainDb: -6 } }
    expect(phrases(doc)).toHaveLength(2)
  })

  it('consonants sound before the beat and the vowel on it', () => {
    const [first] = phrases(song('z z C D', 'sun me'))
    const on = phoneSeconds(['S'])[0]!
    expect(first!.start).toBeCloseTo(1 - on, 5)
    expect(first!.notes[0]!.at).toBeCloseTo(on, 5)
    expect(first!.notes[1]!.at).toBeCloseTo(on + 0.5, 5)
    // at the start of the piece there is no time before the beat
    expect(phrases(song('C D', 'sun me'))[0]).toMatchObject({ start: 0, notes: [{ at: 0 }, {}] })
  })

  it('a grace note takes the syllable of its main note', () => {
    const doc = song('C D', 'one me')
    notesOf(doc).splice(1, 0, { pitch: 52, dur: { base: 16 }, grace: 'appoggiatura' })
    expect(vowels(doc)).toEqual(['AH IY .'])
    notesOf(doc).splice(1, 0, { pitch: 53, dur: { base: 16 }, grace: 'appoggiatura' })
    expect(vowels(doc)).toEqual(['AH IY . .'])
  })

  it('a grace note that ends a bar goes on with the note before it', () => {
    const doc = song('C D E F | G', 'one me go so we')
    notesOf(doc).push({ pitch: 55, dur: { base: 16 }, grace: 'acciaccatura' })
    expect(vowels(doc)).toEqual(['AH IY O O . IY'])
  })

  it('a track without words sings la', () => {
    const doc = song('C D E')
    expect(phrases(doc)[0]!.notes.map((n) => n.syllable?.on.join())).toEqual(['L', 'L', 'L'])
    notesOf(doc)[0]!.slur = { start: [1] }
    notesOf(doc)[1]!.slur = { end: [1] }
    expect(vowels(doc)).toEqual(['A . A'])
  })

  it("another instrument's events carry no words", () => {
    const doc = song('C D', 'one me')
    expect(arrange(doc).tracks[0]!.events[0]!.sung).toEqual({ text: 'one' })
    doc.tracks[0]!.instrument = { preset: 'piano', params: {} }
    expect(arrange(doc).tracks[0]!.events[0]).not.toHaveProperty('sung')
  })
})
