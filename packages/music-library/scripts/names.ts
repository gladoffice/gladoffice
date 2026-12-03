// SPDX-License-Identifier: Apache-2.0
/**
 * Translated piece names and descriptions (docs/spec/music-library.md, Translations):
 * `translations/<lang>.json` keeps each translation with the hash of the English it was
 * made from, so a piece whose English changed (a rename) is offered again and not served
 * with a stale name. zh-TW is generated from zh, never translated.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
// the interface's converter, in template-text mode (a path outside its dictionaries)
import { toTraditional } from '../../../tools/zh-tw.mjs'
import type { LibraryLyrics, LibraryNames } from '../src/catalog'

export const PACKAGE = join(import.meta.dirname, '..')
/** The import sources, outside the repository: GLADOFFICE_MUSIC_LIBRARY, or `music-library/`
 * beside the checkout. */
export const SOURCES =
  process.env.GLADOFFICE_MUSIC_LIBRARY ?? join(import.meta.dirname, '../../../../music-library')
/** the languages translators write; zh-TW follows zh */
export const TRANSLATED = ['fr', 'zh', 'es', 'ja', 'ko'] as const
export const LICENSE = 'SPDX-License-Identifier: Apache-2.0'

export interface Translation {
  name: string
  description: string
  /** `sourceHash` of the English it was made from */
  source: string
  /**
   * `nameHash` of the English name, when only the description changed since (the classical
   * descriptions, Classical pieces): the name is still served, with the English description
   */
  nameSource?: string
}
export interface TranslationFile {
  license: string
  pieces: Record<string, Translation>
}

export function sourceHash(name: string, description: string): string {
  return createHash('sha256').update(`${name}\n${description}`).digest('hex').slice(0, 12)
}

/** The hash of an English name alone (`Translation.nameSource`). */
export const nameHash = (name: string): string => sourceHash(name, '')

export function translationPath(lang: string, root = PACKAGE): string {
  return join(root, 'translations', `${lang}.json`)
}

export function readTranslations(lang: string, root = PACKAGE): TranslationFile {
  const path = translationPath(lang, root)
  if (!existsSync(path)) return { license: LICENSE, pieces: {} }
  return JSON.parse(readFileSync(path, 'utf8')) as TranslationFile
}

/**
 * The served lyrics files (Lyrics in the interface language): per language of
 * `translations/lyrics/` but English (the pieces' own verse 1), its entries for `ids`;
 * zh-TW converted from zh. Languages without one are left out.
 */
export function lyricsFiles(ids: ReadonlySet<string>, root = PACKAGE): Map<string, LibraryLyrics> {
  const folder = join(root, 'translations', 'lyrics')
  const files = new Map<string, LibraryLyrics>()
  if (!existsSync(folder)) return files
  for (const file of readdirSync(folder).sort()) {
    const lang = file.replace(/\.json$/, '')
    if (lang === 'en' || lang === 'zh-TW' || !file.endsWith('.json')) continue
    const { pieces } = JSON.parse(readFileSync(join(folder, file), 'utf8')) as LibraryLyrics
    const own = Object.fromEntries(Object.entries(pieces).filter(([id]) => ids.has(id)))
    if (!Object.keys(own).length) continue
    files.set(lang, { license: LICENSE, pieces: own })
    if (lang === 'zh') {
      const path = 'packages/music-library/translations/lyrics/zh.json'
      const traditional = Object.fromEntries(
        Object.entries(own).map(([id, syllables]) => [
          id,
          syllables.map((s) => toTraditional(s, path)),
        ]),
      )
      files.set('zh-TW', { license: LICENSE, pieces: traditional })
    }
  }
  return files
}

/**
 * The served names files: per language, the translations still current for the English
 * given (a name whose description changed since with the English description); zh-TW
 * converted from zh. Languages without one are left out.
 */
export function namesFiles(
  english: ReadonlyMap<string, { name: string; description: string }>,
  root = PACKAGE,
): Map<string, LibraryNames> {
  const files = new Map<string, LibraryNames>()
  for (const lang of TRANSLATED) {
    const { pieces } = readTranslations(lang, root)
    const current: LibraryNames['pieces'] = {}
    for (const [id, source] of english) {
      const entry = pieces[id]
      if (entry && entry.source === sourceHash(source.name, source.description))
        current[id] = [entry.name, entry.description]
      else if (entry?.nameSource === nameHash(source.name))
        current[id] = [entry.name, source.description]
    }
    if (!Object.keys(current).length) continue
    files.set(lang, { license: LICENSE, pieces: current })
    if (lang === 'zh') {
      const path = 'packages/music-library/translations/zh.json'
      const traditional: LibraryNames['pieces'] = {}
      for (const [id, [name, description]] of Object.entries(current))
        traditional[id] = [toTraditional(name, path), toTraditional(description, path)]
      files.set('zh-TW', { license: LICENSE, pieces: traditional })
    }
  }
  return files
}
