// SPDX-License-Identifier: Apache-2.0
// Searching styles by name and keyword (docs/spec/editors.md, Style panel and picker):
// stylepick gives each style's terms in the user's language and English
// (`searchDocs`), and the template search's tokenizer indexes them, so CJK, Thai and
// accented words match as they do in the template gallery.
import MiniSearch from 'minisearch'
import { indexTokens, isCodedCjk, wordLength } from '../search/templateSearch'
import type { StyleSearchDoc } from './types'

interface Indexed {
  id: string
  terms: string
}

const lowerCase = (term: string) => term.toLowerCase()

/** ranked style ids for a query; every word must match (as a prefix, or with one typo) */
export function buildStyleSearch(docs: StyleSearchDoc[]): (query: string) => string[] {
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
  return (query) => {
    const q = query.trim()
    if (!q) return []
    return mini.search(q).map((hit) => hit.id as string)
  }
}
