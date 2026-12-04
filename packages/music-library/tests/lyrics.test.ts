// SPDX-License-Identifier: Apache-2.0
// Lyrics in the interface language (docs/spec/music-library.md): a song keeps its lyric
// versions in its own file, and opens with the interface language's version as the default.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { applyMusicOps, openMusicFile, parseMusicFile, serializeText } from '@gladoffice/music-core'
import { withLyricsIn } from '../src/lyrics'
import { PACKAGE } from '../scripts/names'

const piece = (id: string) =>
  readFileSync(join(PACKAGE, 'library', 'pieces', `${id}.gladmusic`), 'utf8')
const BIRTHDAY = 'classical-hill-happy-birthday'

describe('library pieces', () => {
  it('no library piece keeps its instrument sounds (the previews render the served text)', () => {
    const folder = join(PACKAGE, 'library', 'pieces')
    for (const name of readdirSync(folder).filter((n) => n.endsWith('.gladmusic'))) {
      const { tracks } = JSON.parse(readFileSync(join(folder, name), 'utf8'))
      const kept = tracks.filter(
        (t: { instrument: object }) => 'voice' in t.instrument || 'engine' in t.instrument,
      )
      expect(kept, name).toEqual([])
    }
  })
})

describe('library lyrics', () => {
  it('a song opens with its version in the interface language as the default', async () => {
    const text = piece(BIRTHDAY)
    expect(parseMusicFile(text).lyrics!.default).toBe('en')
    const opened = async (lang: string) =>
      parseMusicFile(await withLyricsIn(text, lang)).lyrics!.default
    expect(await opened('de')).toBe('de')
    expect(await opened('pt')).toBe('pt')
    expect(await opened('zh')).toBe('zh')
    expect(await opened('zh-TW')).toBe('zh-hant')
    // no version in that language: as stored, byte for byte
    expect(await withLyricsIn(text, 'ja')).toBe(text)
    expect(await withLyricsIn(text, 'en')).toBe(text)
    // only the default moves
    const de = parseMusicFile(await withLyricsIn(text, 'de'))
    expect({ ...de, lyrics: { ...de.lyrics!, default: 'en' } }).toEqual(parseMusicFile(text))
    expect(
      parseMusicFile(await withLyricsIn(piece('classical-liliuokalani-aloha'), 'en')).lyrics,
    ).toEqual({ default: 'en', versions: { haw: { lang: 'haw' }, en: { lang: 'en' } } })
  })

  it('a song that keeps its sounds opens in the interface language too', async () => {
    const kept = applyMusicOps(parseMusicFile(piece(BIRTHDAY)), [
      { op: 'setMaster', keepSounds: true },
    ])
    if ('failure' in kept) throw new Error(kept.failure.error)
    const text = serializeText(kept.doc)
    const opened = await openMusicFile(await withLyricsIn(text, 'de'))
    expect(opened.doc.lyrics!.default).toBe('de')
  })

  it('Happy Birthday keeps fourteen versions, each with a syllable or a hold on all 25 notes', () => {
    const doc = parseMusicFile(piece(BIRTHDAY))
    const ids = Object.keys(doc.lyrics!.versions)
    expect(ids).toEqual([
      'en',
      'zh',
      'zh-hant',
      'de',
      'fr',
      'es',
      'it',
      'ru',
      'cs',
      'ms',
      'vi',
      'ko',
      'ar',
      'pt',
    ])
    expect(doc.lyrics!.versions['zh-hant']).toEqual({ lang: 'zh-Hant' })
    const melody = doc.sections
      .flatMap((section) => section.bars)
      .flatMap((bar) => bar.notes.track1 ?? [])
      .filter((e) => e.pitch !== null)
    expect(melody).toHaveLength(25)
    const sung = (version: string) =>
      melody.map((e) => e.lyric?.find((l) => l.version === version)?.text ?? '_').join(' ')
    expect(sung('en')).toBe(
      'Hap py birth day to you Hap py birth day to you Hap py birth day dear friend _ Hap py birth day to you',
    )
    expect(sung('zh-hant')).toBe(
      '祝 你 生 日 快 樂 祝 你 生 日 快 樂 祝 你 生 日 快 樂 _ 祝 你 生 日 快 樂',
    )
    // every version: a held note follows an extended syllable, nothing else is left empty
    for (const id of ids)
      melody.forEach((e, i) => {
        const own = e.lyric?.find((l) => l.version === id)
        if (!own)
          expect(
            melody[i - 1]?.lyric?.find((l) => l.version === id)?.extend,
            `${id} note ${i + 1}`,
          ).toBe(true)
      })
  })

  it('a song without versions and a newer file open as stored', async () => {
    const plain = piece('classical-bach-air')
    expect(await withLyricsIn(plain, 'de')).toBe(plain)
    const file = JSON.parse(piece(BIRTHDAY))
    file.minor = 9
    const newer = JSON.stringify(file)
    expect(await withLyricsIn(newer, 'de')).toBe(newer)
    expect(serializeText(parseMusicFile(piece(BIRTHDAY)))).toBe(piece(BIRTHDAY))
  })
})
