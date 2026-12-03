// SPDX-License-Identifier: Apache-2.0
// Lyrics in the interface language (docs/spec/music-library.md, Translations).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { parseMusicFile, type MusicDoc } from '@gladoffice/music-core'
import { readEvents, writeEvents } from '@gladoffice/music-core/file-text'
import type { LibraryCatalog, LibraryLyrics } from '../src/catalog'
import { LibraryFiles } from '../src/files'
import { withLyrics, withVerseOne } from '../src/lyrics'
import { CONTENT_LICENSE, PACKAGE, readLyrics } from '../scripts/names'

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
    // every served language is checked against it (readLyrics throws otherwise)
    expect(() => readLyrics()).not.toThrow()
  })

  it('a song opens with the words of the interface language, from its own folder, and only a song waits for them', async () => {
    const catalog = JSON.parse(
      readFileSync(join(library, 'catalog.json'), 'utf8'),
    ) as LibraryCatalog
    const video = JSON.parse(readFileSync(join(library, 'video', 'catalog.json'), 'utf8'))
    const shardId = video.pieces[0].id as string
    const lyrics = (id: string) => ({ license: CONTENT_LICENSE, pieces: { [id]: LA } })
    const served: Record<string, string> = {
      'catalog.json': JSON.stringify({
        ...catalog,
        pieces: catalog.pieces.map((p) => (p.id === ID ? { ...p, lyrics: ['de'] } : p)),
      }),
      'lyrics/de.json': JSON.stringify(lyrics(ID)),
      'video/catalog.json': JSON.stringify({
        ...video,
        pieces: video.pieces.map((p: { id: string }) =>
          p.id === shardId ? { ...p, lyrics: ['de'] } : p,
        ),
      }),
      'video/lyrics/de.json': JSON.stringify(lyrics(shardId)),
    }
    const fetched: string[] = []
    const files = new LibraryFiles(async (url) => {
      const path = decodeURIComponent(url.split('/library/')[1]!)
      fetched.push(path)
      return new Response(served[path] ?? readFileSync(join(library, path)))
    })
    expect(words(parseMusicFile(await files.piece(ID, 'de')))).toBe(
      words(withVerseOne(parseMusicFile(text), LA)!),
    )
    expect(await files.piece(ID, 'fr')).toBe(text)
    expect(await files.piece(ID)).toBe(text)
    expect(fetched.filter((path) => path.includes('lyrics/'))).toEqual(['lyrics/de.json'])
    // an instrumental piece in German fetches no words
    await files.piece('lofi-01', 'de')
    expect(fetched.filter((path) => path.includes('lyrics/'))).toEqual(['lyrics/de.json'])
    // a shard's song reads its shard's file (its score has no words: left as it is)
    const own = readFileSync(join(library, 'pieces', `${shardId}.gladmusic`), 'utf8')
    expect(await files.piece(shardId, 'de')).toBe(own)
    expect(fetched).toContain('video/lyrics/de.json')
  })

  it('a lyrics delivery is checked before anything is written; zh-TW is converted line by line', () => {
    root = mkdtempSync(join(tmpdir(), 'lyrics-'))
    const folder = join(root, 'translations', 'lyrics')
    mkdirSync(folder, { recursive: true })
    const write = (lang: string, pieces: unknown, license = CONTENT_LICENSE) =>
      writeFileSync(join(folder, `${lang}.json`), JSON.stringify({ license, pieces }))
    write('en', english.pieces)
    // made-up words in simplified characters, only to see the conversion keep word context
    write('zh', { [ID]: { score: Array(25).fill('头发').join(' ') } })
    write('fr', { [ID]: { score: 'la' } })
    expect(() => readLyrics(root)).toThrow(/fr\.json.*1 notes, English 25/)
    write('fr', { [ID]: LA }, 'SPDX-License-Identifier: Apache-2.0')
    expect(() => readLyrics(root)).toThrow(/fr\.json: licence must be CC0/)
    writeFileSync(join(folder, 'fr.json'), '{')
    expect(() => readLyrics(root)).toThrow()
    write('fr', { [ID]: LA })
    const files = readLyrics(root)
    expect([...files.keys()]).toEqual(['fr', 'zh', 'zh-TW'])
    expect(files.get('zh-TW')!.pieces[ID]!.score).toMatch(/^頭髮 /)
  })
})
