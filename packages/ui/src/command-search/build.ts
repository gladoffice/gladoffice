// SPDX-License-Identifier: Apache-2.0
// The command search's index (docs/spec/command-search.md, The index and the adapters): built
// when the search opens, from the adapter's live commands and the editor's aliases.
import { normalize, rank } from '@gladoffice/i18n/search-rank'
import type { SearchCommand } from './types'

/** Alias lists keyed by command id: `'image.rotate': 'turn, angle, tilt'`. */
export type AliasTable = Readonly<Record<string, string>>

export interface IndexEntry {
  command: SearchCommand
  /** the normalized fields */
  name: string
  nameEn: string
  aliases: string[]
  /** its menu path, as one text */
  path: string
  /** the editor's order, which breaks ties */
  order: number
}

/** The index: commands deduplicated by id (the first, the editor's own place, wins). */
export function buildIndex(
  commands: readonly SearchCommand[],
  aliasTables: readonly AliasTable[] = [],
): IndexEntry[] {
  const seen = new Set<string>()
  const entries: IndexEntry[] = []
  for (const command of commands) {
    if (!command.id || seen.has(command.id)) continue
    seen.add(command.id)
    const aliases = aliasTables
      .flatMap((table) => (table[command.id] ?? '').split(/[,，、;；]/))
      .map(normalize)
      .filter(Boolean)
    entries.push({
      command,
      name: normalize(command.name),
      nameEn: command.nameEn ? normalize(command.nameEn) : '',
      aliases,
      path: normalize(command.path.join(' ')),
      order: entries.length,
    })
  }
  return entries
}

/** At most this many rows show. */
const MAX_RESULTS = 50

/**
 * The results for `query`, best first (docs/spec/command-search.md, Ranking): the shared
 * tiers of `search-rank` over the name, the English name, the aliases and the menu path; ties:
 * available before disabled, the shorter name, the editor's order. An empty query lists the
 * recently used (`recent`, most recent first) and then the rest in the editor's order.
 */
export function search(
  entries: readonly IndexEntry[],
  query: string,
  recent: readonly string[] = [],
  lang = 'en',
): SearchCommand[] {
  const found = normalize(query)
    ? rank(
        entries,
        query,
        (entry) => ({
          name: entry.name,
          others: [entry.nameEn, ...entry.aliases].filter(Boolean),
          en: entry.nameEn,
          context: entry.path,
        }),
        { lang, first: (entry) => !entry.command.disabled },
      )
    : [
        ...recent.flatMap((id) => entries.filter((entry) => entry.command.id === id)),
        ...entries.filter((entry) => !recent.includes(entry.command.id)),
      ]
  return found.slice(0, MAX_RESULTS).map((entry) => entry.command)
}
