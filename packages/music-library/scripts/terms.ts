// SPDX-License-Identifier: Apache-2.0
/**
 * The search words of the library's values and the labels of its tags
 * (docs/spec/music-library.md, Tags and search words): the English source `terms/en.json`
 * and the translators' `translations/terms/<lang>.json` become `library/terms/<lang>.json`,
 * zh-TW generated from zh. Run alone (`bun scripts/terms.ts`) after a translation lands;
 * the import and `translations.ts apply` write them too (`writeIndex`).
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { toTraditional } from '../../../tools/zh-tw.mjs'
import type { LibraryTerms } from '../src/catalog'
import { TAGS } from '../src/tags'
import { PACKAGE, loadLyricsDeliveries } from './names'

/** the dictionary keys a terms file may give words to besides tags (tests check they exist) */
const VALUE_KEY = /^(style|mood|use|instrument|place|people|region|group)_\S+$/

/** What is wrong with a terms file's entries: unknown keys, missing or empty words. */
export function termsProblems(terms: LibraryTerms, lang: string): string[] {
  const problems: string[] = []
  for (const [key, words] of Object.entries(terms)) {
    const known = key.startsWith('tag_') ? TAGS.has(key.slice(4)) : VALUE_KEY.test(key)
    if (!known) problems.push(`${lang}: ${key} names no tag or dictionary value`)
    if (
      !Array.isArray(words) ||
      !words.length ||
      words.some((w) => typeof w !== 'string' || !w.trim())
    )
      problems.push(`${lang}: ${key} needs a list of words`)
  }
  if (lang === 'en')
    for (const tag of TAGS.keys())
      if (!terms[`tag_${tag}`]) problems.push(`en: tag_${tag} has no label`)
  return problems
}

const clean = (words: readonly string[]) => [...new Set(words.map((w) => w.trim()))]

/** Every language's terms: English, the translations, and zh-TW from zh. */
export function termsFiles(root = PACKAGE): Map<string, LibraryTerms> {
  const read = (path: string) => JSON.parse(readFileSync(path, 'utf8')) as LibraryTerms
  const files = new Map<string, LibraryTerms>([['en', read(join(root, 'terms', 'en.json'))]])
  const dir = join(root, 'translations', 'terms')
  if (existsSync(dir))
    for (const name of readdirSync(dir).sort()) {
      if (!name.endsWith('.json')) continue
      files.set(name.slice(0, -5), read(join(dir, name)))
    }
  const problems = [...files].flatMap(([lang, terms]) => termsProblems(terms, lang))
  if (problems.length) throw new Error(`Terms:\n${problems.join('\n')}`)
  for (const [lang, terms] of files)
    files.set(
      lang,
      Object.fromEntries(Object.entries(terms).map(([key, words]) => [key, clean(words)])),
    )
  const zh = files.get('zh')
  if (zh) {
    const path = 'packages/music-library/translations/terms/zh.json'
    files.set(
      'zh-TW',
      Object.fromEntries(
        Object.entries(zh).map(([key, words]) => [
          key,
          clean(words.map((word) => toTraditional(word, path))),
        ]),
      ),
    )
  }
  return files
}

/** `library/terms/<lang>.json`, one key per line; returns each file's size. */
export function writeTerms(
  library = join(PACKAGE, 'library'),
  root = PACKAGE,
): { lang: string; bytes: number }[] {
  const files = termsFiles(root)
  rmSync(join(library, 'terms'), { recursive: true, force: true })
  mkdirSync(join(library, 'terms'))
  const sizes: { lang: string; bytes: number }[] = []
  for (const [lang, terms] of files) {
    const lines = Object.keys(terms)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${JSON.stringify(terms[key])}`)
    const text = `{\n${lines.join(',\n')}\n}\n`
    writeFileSync(join(library, 'terms', `${lang}.json`), text)
    sizes.push({ lang, bytes: Buffer.byteLength(text) })
  }
  return sizes
}

if (import.meta.main) {
  // the lyrics deliveries are checked before anything is written (Lyrics)
  loadLyricsDeliveries()
  const sizes = writeTerms()
  console.log(sizes.map(({ lang, bytes }) => `${lang} ${(bytes / 1024).toFixed(1)} KiB`).join(', '))
}
