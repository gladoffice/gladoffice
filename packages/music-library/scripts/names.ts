// SPDX-License-Identifier: Apache-2.0
/**
 * Translated piece names and descriptions (docs/spec/music-library.md, Translations):
 * `translations/<lang>.json` keeps each translation with the hash of the English it was
 * made from, so a piece whose English changed (a rename) is offered again and not served
 * with a stale name. zh-TW is generated from zh, never translated.
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
// the interface's converter, in template-text mode (a path outside its dictionaries)
import { toTraditional } from '../../../tools/zh-tw.mjs'
import type { LibraryNames } from '../src/catalog'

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
