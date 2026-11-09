// SPDX-License-Identifier: Apache-2.0
// The search's synonyms (docs/spec/styles-site.md, Search): the template search's lexicon,
// cut to the concepts that can matter for styles. Build time only.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Lexicon } from '../../../../packages/artboard/src/search/expand'
import { CJK_RE } from '../../../../packages/artboard/src/search/lexicon-shards.mjs'
import { REPO } from './paths.mjs'
import { fold, type Entry } from './search-core'

const SEARCH = join(REPO, 'packages', 'templates', 'src', 'search')

/** The lexicon of one language: its numbered shards merged (concept → terms), or none. */
export function readLexicon(lang: string): Lexicon {
  const counts = JSON.parse(
    readFileSync(join(SEARCH, '..', 'lexicon-shards.json'), 'utf8'),
  ) as Record<string, number>
  const out: Lexicon = {}
  for (let n = 0; n < (counts[lang] ?? 0); n++) {
    const file = join(SEARCH, `lexicon.${lang}.${n}.json`)
    if (!existsSync(file)) continue
    for (const [concept, terms] of Object.entries(
      JSON.parse(readFileSync(file, 'utf8')) as Lexicon,
    ))
      out[concept] = [...(out[concept] ?? []), ...terms]
  }
  return out
}

/**
 * The concepts of `tables` (the page language's lexicon and English's) a style search can
 * use: those with a word, the concept's own English one included, that occurs in some
 * entry's text, and at least one other word to offer. Each keeps its terms folded as the
 * index is, without the concept itself.
 */
export function styleSynonyms(entries: readonly Entry[], tables: Lexicon[]): Lexicon {
  const hay = ` ${entries.map((e) => e[2]).join(' ')} `
  const words = new Set(hay.split(' '))
  const occurs = (word: string) =>
    CJK_RE.test(word) || word.includes(' ') ? hay.includes(word) : words.has(word)
  const merged = new Map<string, Set<string>>()
  for (const table of tables)
    for (const [concept, terms] of Object.entries(table)) {
      const own = merged.get(concept) ?? new Set<string>()
      for (const term of terms) own.add(fold(term))
      merged.set(concept, own)
    }
  const out: Lexicon = {}
  for (const [concept, terms] of merged) {
    const key = fold(concept)
    terms.delete(key)
    terms.delete('')
    if (terms.size && (occurs(key) || [...terms].some(occurs))) out[concept] = [...terms]
  }
  return out
}
