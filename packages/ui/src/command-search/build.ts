// SPDX-License-Identifier: Apache-2.0
// The command search's index (docs/spec/command-search.md, The index and the adapters): built
// when the search opens, from the adapter's live commands and the editor's aliases.
import { normalize, scoreFields } from './match'
import type { SearchCommand } from './types'

/** Alias lists keyed by command id: `'image.rotate': 'turn, angle, tilt'`. */
export type AliasTable = Readonly<Record<string, string>>

export interface IndexEntry {
  command: SearchCommand
  /** the normalized fields */
  name: string
  nameEn: string
  aliases: string[]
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
      order: entries.length,
    })
  }
  return entries
}

/** At most this many rows show. */
export const MAX_RESULTS = 50

/**
 * The results for `query`, best first: the matcher's tiers, then a small boost for the
 * recently used (`recent`, most recent first), then the editor's order. An empty query lists
 * the recently used first and then the rest in order.
 */
export function search(
  entries: readonly IndexEntry[],
  query: string,
  recent: readonly string[] = [],
): SearchCommand[] {
  const q = normalize(query)
  const boost = (id: string) => {
    const at = recent.indexOf(id)
    return at < 0 ? 0 : 30 - at
  }
  const scored = entries
    .map((entry) => ({
      entry,
      score: q ? scoreFields(q, entry) : 1,
    }))
    .filter(({ score }) => score > 0)
    .map(({ entry, score }) => ({ entry, score: score + boost(entry.command.id) }))
  scored.sort((a, b) => b.score - a.score || a.entry.order - b.entry.order)
  return scored.slice(0, MAX_RESULTS).map(({ entry }) => entry.command)
}
