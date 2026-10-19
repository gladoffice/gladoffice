// SPDX-License-Identifier: Apache-2.0
import type { TemplateMeta } from '../types'

export interface StyleChoice {
  id: string
  /** the style's name in the reader's language */
  name: string
  /** templates in scope with this style */
  count: number
}

/** The styles of `index` that have a name, most used first, then by name. */
export function styleChoices(
  index: TemplateMeta[],
  names: Record<string, string>,
  locale?: string,
): StyleChoice[] {
  const counts = new Map<string, number>()
  for (const meta of index)
    for (const id of meta.styles ?? []) counts.set(id, (counts.get(id) ?? 0) + 1)
  return [...counts]
    .flatMap(([id, count]) => (names[id] ? [{ id, name: names[id], count }] : []))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, locale))
}

/** The search text with a style's name added, unless it already holds it. */
export function withSearchTerm(query: string, term: string): string {
  const text = query.trim()
  if (text.toLowerCase().includes(term.toLowerCase())) return text
  return text ? `${text} ${term}` : term
}
