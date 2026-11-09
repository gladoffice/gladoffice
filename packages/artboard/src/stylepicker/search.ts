// SPDX-License-Identifier: Apache-2.0
// Searching styles by name and keyword (docs/spec/editors.md, Style picker):
// stylepick gives each style's terms in the user's language and English
// (`searchDocs`), and the template search's tokenizer indexes them, so CJK, Thai and
// accented words match as they do in the template gallery. Before the index, a name
// that starts as the query is typed comes first, whatever the length of its words; after
// the exact hits, those a synonym from the template search's lexicon finds (expand.ts).
import MiniSearch from 'minisearch'
import type { Expansion } from '../search/expand'
import { foldDiacritics, indexTokens, isCodedCjk, wordLength } from '../search/templateSearch'
import type { StyleSearchDoc } from './types'

interface Indexed {
  id: string
  terms: string
}

const lowerCase = (term: string) => term.toLowerCase()
/** lower case, without diacritics, one space between words */
const fold = (text: string) => foldDiacritics(text.toLowerCase()).replace(/\s+/g, ' ').trim()
/** a name's words: split at spaces, hyphens and other punctuation */
const words = (folded: string) => folded.split(/[\s\p{P}]+/u).filter(Boolean)

/**
 * How well a style's name answers a query typed so far: 0 when the name starts with it,
 * 1 when the name's words start with the query's words in order, else -1.
 */
function namePrefix(name: string, nameWords: string[], query: string, queryWords: string[]) {
  if (name.startsWith(query)) return 0
  let at = 0
  for (const word of queryWords) {
    while (at < nameWords.length && !nameWords[at]!.startsWith(word)) at++
    if (at++ >= nameWords.length) return -1
  }
  return queryWords.length ? 1 : -1
}

type Query = { combineWith: 'AND' | 'OR'; queries: (string | Query)[] }

/**
 * Ranked style ids for a query: the styles whose name (a doc's first term, the name in
 * the user's language) starts as the query does, shortest name first, then the index's
 * hits, where every word must match (as a prefix, or with one typo), then the hits where
 * each query word may be any word of a concept it stands for in `expansion`'s lexicon
 * (editors.md, Style picker › Search). The expansion may grow after this is built.
 */
export function buildStyleSearch(
  docs: StyleSearchDoc[],
  expansion?: Expansion,
): (query: string) => string[] {
  const mini = new MiniSearch<Indexed>({
    fields: ['terms'],
    storeFields: ['id'],
    tokenize: indexTokens,
    processTerm: lowerCase,
    searchOptions: {
      processTerm: lowerCase,
      // one or two letters match whole words: as prefixes they would match nearly all
      prefix: (term: string) => wordLength(term) > 2,
      fuzzy: (term: string) => (isCodedCjk(term) || term.length < 4 ? false : 0.2),
      combineWith: 'AND',
    },
  })
  // names, aliases and keywords: one line each, so a phrase never spans two of them
  mini.addAll(docs.map((doc) => ({ id: doc.id, terms: doc.terms.join('\n') })))
  const names = docs.map((doc) => {
    const name = fold(doc.terms[0] ?? '')
    return { id: doc.id, name, words: words(name) }
  })
  return (query) => {
    const q = fold(query)
    if (!q) return []
    const queryWords = words(q)
    const tiers: { id: string; tier: number; length: number; at: number }[] = []
    names.forEach((n, at) => {
      const tier = namePrefix(n.name, n.words, q, queryWords)
      if (tier >= 0) tiers.push({ id: n.id, tier, length: n.name.length, at })
    })
    tiers.sort((a, b) => a.tier - b.tier || a.length - b.length || a.at - b.at)
    const ids = tiers.map((hit) => hit.id)
    const seen = new Set(ids)
    const add = (hits: { id: unknown }[]) => {
      for (const hit of hits) {
        const id = hit.id as string
        if (!seen.has(id)) {
          seen.add(id)
          ids.push(id)
        }
      }
    }
    add(mini.search(query.trim()))
    if (expansion && !expansion.empty) {
      const slots = expansion.slots(query)
      // each alternative is its own AND node: a CJK word is many unigrams and bigrams
      const any = (alts: string[]): Query => ({
        combineWith: 'OR',
        queries: alts.map((alt) => ({ combineWith: 'AND', queries: [alt] })),
      })
      if (slots.some((slot) => slot.concepts.length > 1))
        add(
          mini.search({
            combineWith: 'AND',
            queries: slots.map((slot) =>
              any([...new Set([...slot.alts, ...expansion.synonyms(slot.concepts)])]),
            ),
          } as never),
        )
    }
    return ids
  }
}
