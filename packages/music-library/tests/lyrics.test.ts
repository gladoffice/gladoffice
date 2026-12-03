// SPDX-License-Identifier: Apache-2.0
// Lyrics in the interface language (docs/spec/music-library.md, Translations).
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseMusicFile, type MusicDoc } from '@gladoffice/music-core'
import { readEvents, writeEvents } from '@gladoffice/music-core/file-text'
import { pieceFile, type LibraryLyrics } from '../src/catalog'
import { LibraryFiles } from '../src/files'
import { withLyrics, withVerseOne } from '../src/lyrics'
import { addClassical } from '../scripts/classical'
import { fittingLyrics, readIndex, writeIndex } from '../scripts/library-files'
import { CONTENT_LICENSE, PACKAGE, loadLyricsDeliveries } from '../scripts/names'

const ID = 'classical-hill-happy-birthday'
const library = join(PACKAGE, 'library')
const text = readFileSync(join(library, 'pieces', `${ID}.gladmusic`), 'utf8')
const english = JSON.parse(
  readFileSync(join(PACKAGE, 'translations', 'lyrics', 'en.json'), 'utf8'),
) as LibraryLyrics
/** neutral syllables, as many as the English: no translation, only the shape of one */
const LA = { score: 'La-la la-la la la La-la la-la la la La-la la-la la la_ La-la la-la la la' }
const bars = (doc: MusicDoc) => doc.sections[0]!.bars
const voice = (doc: MusicDoc, bar: number) => bars(doc)[bar]!.notes.track1!
const words = (doc: MusicDoc) =>
  bars(doc)
    .flatMap((bar) => bar.notes.track1 ?? [])
    .map((e) => e.lyric?.find((l) => (l.verse ?? 1) === 1)?.text ?? '')
    .join(' ')

let root: string | undefined
afterEach(() => root && rmSync(root, { recursive: true, force: true }))

describe('lyrics', () => {
  it('the words of a language replace verse 1 and keep the other verses', () => {
    const doc = parseMusicFile(text)
    voice(doc, 1)[0]!.lyric!.push({ text: 'two', verse: 2 })
    const sung = withVerseOne(doc, LA)!
    expect(voice(sung, 0)[0]!.lyric).toEqual([{ text: 'La', syllabic: 'begin' }])
    expect(voice(sung, 1)[0]!.lyric).toEqual([
      { text: 'la', syllabic: 'begin' },
      { text: 'two', verse: 2 },
    ])
    // the note the words hold over sings nothing; notes and marks stay
    expect(voice(sung, 6)[0]!.lyric).toEqual([{ text: 'la', extend: true }])
    expect(voice(sung, 6)[1]!.lyric).toBeUndefined()
    const notes = (d: MusicDoc) => JSON.stringify(d, (k, v) => (k === 'lyric' ? undefined : v))
    expect(notes(sung)).toBe(notes(doc))
    expect(parseMusicFile(withLyrics(text, LA))).toEqual(withVerseOne(parseMusicFile(text), LA))
  })

  it('grace notes and tied notes take no syllable, as in the editor', () => {
    const doc = parseMusicFile(text)
    bars(doc)[0]!.notes.track1 = readEvents(
      `C5/16;acciaccatura ${writeEvents(voice(doc, 0), 'G major')}`,
    )
    bars(doc)[2]!.notes.track1 = readEvents('F#4/4~ F#4/4 D4/8 D4/8')
    const sung = withVerseOne(doc, LA)!
    expect(voice(sung, 0).map((e) => e.lyric?.[0]?.text)).toEqual([undefined, 'La', 'la'])
    expect(voice(sung, 2).map((e) => e.lyric?.[0]?.text)).toEqual(['la', undefined, 'La', 'la'])
  })

  it('words that do not fit, or a file of a newer version, leave the piece as it is', () => {
    expect(withLyrics(text, { other: LA.score })).toBe(text)
    expect(withLyrics(text, { score: `${LA.score} la` })).toBe(text)
    const newer = text.replace('"schema": 2,', '"schema": 2,\n  "minor": 1,')
    expect(newer).not.toBe(text)
    expect(withLyrics(newer, LA)).toBe(newer)
    // a stale or all-held entry would erase the words; a malformed one is no song
    expect(withLyrics(text, { score: 'la' })).toBe(text)
    expect(withLyrics(text, { score: Array(25).fill('_').join(' ') })).toBe(text)
    expect(withLyrics(text, { score: 42 } as never)).toBe(text)
    expect(withLyrics(text, null as never)).toBe(text)
  })

  it("the English lyrics source is the pieces' own verse 1", () => {
    expect(english.license).toBe(CONTENT_LICENSE)
    expect(Object.keys(english.pieces)).toContain(ID)
    for (const [id, own] of Object.entries(english.pieces)) {
      const doc = parseMusicFile(readFileSync(join(library, 'pieces', `${id}.gladmusic`)))
      expect(withVerseOne(doc, own), id).toEqual(doc)
    }
    expect(words(parseMusicFile(text))).toBe(
      'Hap py birth day to you Hap py birth day to you Hap py birth day dear friend  Hap py birth day to you',
    )
    // every served language is checked against it (the loader throws otherwise)
    expect(() => loadLyricsDeliveries()).not.toThrow()
  })

  it('words across sections follow a note tied over the section break', () => {
    const doc = parseMusicFile(text)
    const bar = bars(doc)[1]!
    const section = (id: string, line: string) => ({
      ...doc.sections[0]!,
      id,
      name: id,
      bars: [{ ...bar, notes: { ...bar.notes, track1: readEvents(line) } }],
    })
    doc.sections = [
      section('a', 'E4/4;lyric=one D4/4;lyric=two G4/4~;lyric=three'),
      section('b', 'G4/4 A4/4;lyric=four B4/4;lyric=five'),
    ]
    doc.form = ['a', 'b']
    const sung = withVerseOne(doc, { a: 'w1 w2 w3', b: 'w4 w5' })!
    expect(sung.sections[1]!.bars[0]!.notes.track1!.map((e) => e.lyric?.[0]?.text)).toEqual([
      undefined,
      'w4',
      'w5',
    ])
    // a section with words that the delivery leaves out keeps the song as it is
    expect(withVerseOne(doc, { a: 'w1 w2 w3' })).toBeNull()
    expect(withVerseOne(doc, {})).toBeNull()
    // the form's order decides: stored a, b, c but played a, c, b, the tie goes into c
    doc.sections.push(section('c', 'G4/4 D4/4;lyric=six E4/4;lyric=seven'))
    doc.form = ['a', 'c', 'b']
    doc.sections[1] = section('b', 'A4/4;lyric=four B4/4;lyric=five C5/4;lyric=eight')
    const played = withVerseOne(doc, { a: 'w1 w2 w3', b: 'w4 w5 w8', c: 'w6 w7' })!
    const line = (s: number) =>
      played.sections[s]!.bars[0]!.notes.track1!.map((e) => e.lyric?.[0]?.text)
    expect(line(1)).toEqual(['w4', 'w5', 'w8'])
    expect(line(2)).toEqual([undefined, 'w6', 'w7'])
    // a bar without the track is a full-bar rest: no tie runs through it
    doc.sections[0]!.bars.push({ ...bar, notes: {} })
    expect(withVerseOne(doc, { a: 'w1 w2 w3', b: 'w4 w5 w8', c: 'w0 w6 w7' })).not.toBeNull()
  })

  it('a song opens with the words of the interface language from the files writeIndex wrote, and only a song waits for them', async () => {
    const { catalog, descriptions } = readIndex(library)
    const de = new Map([['de', { license: CONTENT_LICENSE, pieces: { [ID]: LA } }]])
    for (const shard of [false, true]) {
      const out = mkdtempSync(join(tmpdir(), 'lyrics-lib-'))
      try {
        mkdirSync(join(out, 'pieces'))
        for (const id of [ID, 'lofi-01'])
          writeFileSync(join(out, pieceFile(id)), readFileSync(join(library, pieceFile(id))))
        const pieces = catalog.pieces.map((p) =>
          p.id === ID && shard ? { ...p, collection: 'video-score' as const } : p,
        )
        writeIndex({ ...catalog, pieces }, descriptions, out, de)
        const fetched: string[] = []
        const files = new LibraryFiles(async (url) => {
          const path = decodeURIComponent(url.split('/library/')[1]!)
          fetched.push(path)
          return new Response(readFileSync(join(out, path)))
        })
        const lyricsFiles = () => fetched.filter((path) => path.includes('lyrics/'))
        await files.piece('lofi-01', 'de')
        expect(lyricsFiles(), 'an instrumental piece fetches no words').toEqual([])
        expect(words(parseMusicFile(await files.piece(ID, 'de')))).toBe(
          words(withVerseOne(parseMusicFile(text), LA)!),
        )
        expect(await files.piece(ID, 'fr')).toBe(text)
        expect(await files.piece(ID)).toBe(text)
        expect(lyricsFiles()).toEqual([shard ? 'video/lyrics/de.json' : 'lyrics/de.json'])
      } finally {
        rmSync(out, { recursive: true, force: true })
      }
    }
  })

  it('a language is offered only for songs its words fit as the app writes them', () => {
    const long = { score: LA.score.replace('La-la', `${'x'.repeat(41)}-la`) }
    const delivered = new Map([
      ['de', { license: CONTENT_LICENSE, pieces: { [ID]: LA } }],
      ['fr', { license: CONTENT_LICENSE, pieces: { [ID]: {} } }],
      ['it', { license: CONTENT_LICENSE, pieces: { [ID]: long } }],
    ])
    expect([...fittingLyrics(delivered, library).keys()]).toEqual(['de'])
  })

  it('a bad lyrics delivery stops the classical step before it writes a score', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lyrics-'))
    root = dir
    const folder = join(dir, 'translations', 'lyrics')
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, 'en.json'), JSON.stringify(english))
    writeFileSync(join(folder, 'fr.json'), '{')
    const out = join(dir, 'library')
    mkdirSync(join(out, 'pieces'), { recursive: true })
    expect(() => addClassical(join(dir, 'no-source'), out, [ID], dir)).toThrow(SyntaxError)
    expect(readdirSync(join(out, 'pieces'))).toEqual([])
  })

  it('a lyrics delivery is checked before anything is written; zh-TW is converted word by word', () => {
    const dir = mkdtempSync(join(tmpdir(), 'lyrics-'))
    root = dir
    const folder = join(dir, 'translations', 'lyrics')
    mkdirSync(folder, { recursive: true })
    const write = (lang: string, pieces: unknown, license = CONTENT_LICENSE) =>
      writeFileSync(join(folder, `${lang}.json`), JSON.stringify({ license, pieces }))
    const load = () => loadLyricsDeliveries(dir)
    write('en', english.pieces)
    // made-up words in simplified characters, only to see the conversion keep word context
    write('zh', { [ID]: { score: `${Array(12).fill('头-发').join(' ')} 头` } })
    write('fr', { [ID]: { score: 'la' } })
    expect(load).toThrow(/fr\.json.*1 notes and 1 syllables, English 25 and 24/)
    write('fr', { [ID]: { score: Array(25).fill('_').join(' ') } })
    expect(load).toThrow(/fr\.json.*25 notes and 0 syllables/)
    write('fr', { [ID]: null })
    expect(load).toThrow(/fr\.json: .* is not sections of text/)
    write('fr', { [ID]: { score: 42 } })
    expect(load).toThrow(/fr\.json: .* section score is not text/)
    write('fr', { [ID]: LA }, 'SPDX-License-Identifier: Apache-2.0')
    expect(load).toThrow(/fr\.json: licence must be CC0/)
    writeFileSync(join(folder, 'fr.json'), '{')
    expect(load).toThrow(SyntaxError)
    write('fr', { [ID]: LA })
    const files = load()
    expect([...files.keys()]).toEqual(['fr', 'zh', 'zh-TW'])
    // a word sung over two notes keeps its context
    expect(files.get('zh-TW')!.pieces[ID]!.score).toMatch(/^頭-髮 頭-髮 /)
    // a word whose zh-TW form has another length is refused, not guessed
    write('zh', { [ID]: { score: `互-联-网 ${Array(11).fill('头-发').join(' ')}` } })
    expect(load).toThrow(/zh-TW changes the length of "互联网"/)
  })
})
