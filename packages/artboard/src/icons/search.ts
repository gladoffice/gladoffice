// SPDX-License-Identifier: Apache-2.0
import { namesFirst, namesIndex, namesQuery, type NamesIndex } from '@gladoffice/i18n/search-rank'

/** "ArrowUpRight", "arrow-up-right" → "arrow up right" for display and search */
export const iconWords = (name: string): string =>
  name
    .replace(/([a-z])([A-Z0-9])/g, '$1 $2')
    .replace(/-/g, ' ')
    .toLowerCase()

/** each icon set's names index, built on its first search */
const indexes = new WeakMap<readonly string[], NamesIndex<string>>()

/**
 * The icon picker's search (docs/spec/editors/design-objects.md, Icons): the names of `all`
 * whose words hold the query, or whose name without spaces and hyphens holds it without
 * spaces; the names that start with the query first, then the icons the query names first
 * (libraries.md, 10, Search order), each group in the set's order; a query of the interface
 * language's (`lang`) stop words alone names none.
 */
export function searchIconNames(all: readonly string[], query: string, lang = 'en'): string[] {
  const q = query.trim().toLowerCase()
  const hits = all.filter(
    (n) =>
      iconWords(n).includes(q) || n.toLowerCase().replace(/-/g, '').includes(q.replace(/\s+/g, '')),
  )
  hits.sort((a, b) => Number(!iconWords(a).startsWith(q)) - Number(!iconWords(b).startsWith(q)))
  if (!namesQuery(q, lang)) return hits
  let index = indexes.get(all)
  if (!index) indexes.set(all, (index = namesIndex(all.map((n) => [n, [iconWords(n)]] as const))))
  return namesFirst(hits, q, index, lang)
}
