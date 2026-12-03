// SPDX-License-Identifier: Apache-2.0
// Lyrics in the interface language (docs/spec/music-library.md, Translations).
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readMusicText } from '@gladoffice/music-core/file-text'
import type { LibraryCatalog, LibraryLyrics } from '../src/catalog'
import { LibraryFiles } from '../src/files'
import { verseOne, withLyrics, withVerseOne } from '../src/lyrics'
import { lyricsFiles, PACKAGE } from '../scripts/names'

const ID = 'classical-hill-happy-birthday'
const library = join(PACKAGE, 'library')
const text = readFileSync(join(library, 'pieces', `${ID}.gladmusic`), 'utf8')
const english = verseOne(readMusicText(text))!
/** made-up syllables, one per note: no translation, only the shape of one */
const other = english.map((s, i) => (s ? `w${i}${s.endsWith('_') ? '_' : ''}` : ''))

let root: string | undefined
afterEach(() => root && rmSync(root, { recursive: true, force: true }))

describe('lyrics', () => {
  it('the syllables of a language replace verse 1 and keep the other verses', () => {
    const doc = readMusicText(text)
    const first = doc.sections[0]!.bars[1]!.notes.track1![0]!
    first.lyric = [...first.lyric!, { text: 'two', verse: 2 }]
    const sung = withVerseOne(doc, ['Ein-', '-mal', ...other.slice(2)])
    expect(verseOne(sung)).toEqual(['Ein-', '-mal', ...other.slice(2)])
    expect(sung.sections[0]!.bars[0]!.notes.track1![0]!.lyric).toEqual([
      { text: 'Ein', syllabic: 'begin' },
    ])
    expect(sung.sections[0]!.bars[1]!.notes.track1![0]!.lyric).toEqual([
      { text: 'w2' },
      { text: 'two', verse: 2 },
    ])
    // the note the English holds over sings nothing; the notes and the rest stay
    expect(sung.sections[0]!.bars[6]!.notes.track1![1]!.lyric).toBeUndefined()
    const notes = (d: typeof doc) => JSON.stringify(d, (k, v) => (k === 'lyric' ? undefined : v))
    expect(notes(sung)).toBe(notes(doc))
    expect(readMusicText(withLyrics(text, other)).sections).toEqual(
      withVerseOne(readMusicText(text), other).sections,
    )
  })

  it('an entry of the wrong length leaves the piece as it is', () => {
    expect(withLyrics(text, other.slice(1))).toBe(text)
    expect(withLyrics(text, [...other, 'x'])).toBe(text)
  })

  it("the English lyrics source is the pieces' own verse 1", () => {
    const source = JSON.parse(
      readFileSync(join(PACKAGE, 'translations', 'lyrics', 'en.json'), 'utf8'),
    ) as LibraryLyrics
    expect(Object.keys(source.pieces)).toContain(ID)
    expect(english).toHaveLength(25)
    for (const [id, syllables] of Object.entries(source.pieces)) {
      const own = readFileSync(join(library, 'pieces', `${id}.gladmusic`), 'utf8')
      expect(verseOne(readMusicText(own)), id).toEqual(syllables)
    }
    // every other language has one syllable per note of its piece
    for (const file of readdirSync(join(PACKAGE, 'translations', 'lyrics'))) {
      const { pieces } = JSON.parse(
        readFileSync(join(PACKAGE, 'translations', 'lyrics', file), 'utf8'),
      ) as LibraryLyrics
      for (const [id, syllables] of Object.entries(pieces))
        expect(syllables, `${file} ${id}`).toHaveLength(source.pieces[id]!.length)
    }
  })

  it('a piece opens with the lyrics of the interface language and falls back to its own', async () => {
    const catalog = JSON.parse(readFileSync(join(library, 'catalog.json'), 'utf8'))
    const served: Record<string, string> = {
      'catalog.json': JSON.stringify({ ...catalog, lyricLangs: ['de'] } satisfies LibraryCatalog),
      'lyrics/de.json': JSON.stringify({ license: '', pieces: { [ID]: other } }),
    }
    const fetched: string[] = []
    const files = new LibraryFiles(async (url) => {
      const path = decodeURIComponent(url.split('/library/')[1]!)
      fetched.push(path)
      return new Response(served[path] ?? readFileSync(join(library, path)))
    })
    expect(verseOne(readMusicText(await files.piece(ID, 'de')))).toEqual(other)
    expect(await files.piece(ID, 'fr')).toBe(text)
    expect(await files.piece(ID)).toBe(text)
    expect(fetched).not.toContain('lyrics/fr.json')
    expect(fetched.filter((path) => path === 'lyrics/de.json')).toHaveLength(1)
  })

  it("the served lyrics files are every language but English, for the folder's pieces, zh-TW generated", () => {
    root = mkdtempSync(join(tmpdir(), 'lyrics-'))
    mkdirSync(join(root, 'translations', 'lyrics'), { recursive: true })
    const write = (lang: string, pieces: Record<string, string[]>) =>
      writeFileSync(
        join(root!, 'translations', 'lyrics', `${lang}.json`),
        JSON.stringify({ license: '', pieces }),
      )
    write('en', { [ID]: english })
    // made-up syllables in simplified characters, only to see zh-TW converted
    write('zh', { [ID]: ['门', '乐', ''], other: ['x'] })
    write('fr', { elsewhere: ['y'] })
    const files = lyricsFiles(new Set([ID]), root)
    expect([...files.keys()]).toEqual(['zh', 'zh-TW'])
    expect(files.get('zh')!.pieces).toEqual({ [ID]: ['门', '乐', ''] })
    expect(files.get('zh-TW')!.pieces[ID]).toEqual(['門', '樂', ''])
  })
})
