// SPDX-License-Identifier: Apache-2.0
/**
 * Searching the model library (docs/spec/scene3d.md, Model library): every word of the
 * query must match the start of a word of the name, a tag, the category or the pack name
 * (a word in a script without spaces matches anywhere); a localised entry's English name
 * and tags match as well as its own. Ranked name first, then tags, then
 * category and pack; ties keep the catalogue order. Filters by category and source. The models
 * the query names come first (libraries.md, 10, Search order).
 */
import { namesFirst, namesIndex, namesQuery, type NamesIndex } from '@gladoffice/i18n/search-rank'
import type { ModelCatalogue, ModelCategory, ModelEntry, ModelSource } from './catalogue'

export interface ModelQuery {
  query?: string
  category?: ModelCategory | null
  source?: ModelSource | null
  /** the query's lexicon positions (`rankEntries`) */
  positions?: QueryPositions
  /** the interface language, for the query's function words (names first) */
  lang?: string
}

/** Lower case, Latin accents dropped, anything but letters and digits a single space. */
export function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}]+/gu, ' ')
    .trim()
}

const NO_SPACES =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Thai}]/u
const WEIGHTS = [4, 2, 1] as const

function fieldsOf(entry: ModelEntry, packNames: Map<string, string>): string[] {
  const { en } = entry
  return [
    normalize(en ? `${entry.name} ${en.name}` : entry.name),
    normalize([...entry.tags, ...(en?.tags ?? [])].join(' ')),
    normalize(`${entry.category} ${packNames.get(entry.pack) ?? ''}`),
  ]
}

const matches = (field: string, term: string) =>
  NO_SPACES.test(term) ? field.includes(term) : ` ${field}`.includes(` ${term}`)

/** a query's lexicon positions: per position its typed words and English concepts */
export type QueryPositions = readonly (readonly string[])[]

/** the score of `fields` for every choice of words (weights by field), or -1 */
function scoreOf(fields: readonly string[], choices: readonly (readonly string[])[]): number {
  let score = 0
  for (const alts of choices) {
    let best = 0
    for (const term of alts) {
      const at = fields.findIndex((field) => matches(field, term))
      if (at >= 0) best = Math.max(best, WEIGHTS[at as 0 | 1 | 2] ?? 0)
    }
    if (!best) return -1
    score += best
  }
  return score
}

/**
 * The `entries` every word of `query` matches in their `fieldsOf` (the first field weighs
 * most), best first, ties in their order; all of them for an empty query. Then those that
 * every one of the query's lexicon `positions` matches through one of its words or English
 * concepts (docs/spec/libraries.md, 9, Search in any language), ranked the same way.
 */
export function rankEntries<T>(
  entries: readonly T[],
  query: string,
  fieldsOf: (entry: T) => string[],
  positions: QueryPositions = [],
): T[] {
  const terms = [...new Set(normalize(query).split(' ').filter(Boolean))]
  if (!terms.length) return [...entries]
  const words = terms.map((term) => [term])
  const alternatives = positions.map((alts) => alts.map(normalize).filter(Boolean))
  const own: { entry: T; score: number; order: number }[] = []
  const more: typeof own = []
  entries.forEach((entry, order) => {
    const fields = fieldsOf(entry)
    const score = scoreOf(fields, words)
    if (score >= 0) own.push({ entry, score, order })
    else if (alternatives.length) {
      const extra = scoreOf(fields, alternatives)
      if (extra >= 0) more.push({ entry, score: extra, order })
    }
  })
  const ranked = (list: typeof own) =>
    list.sort((a, b) => b.score - a.score || a.order - b.order).map((item) => item.entry)
  return [...ranked(own), ...ranked(more)]
}

/** The models that match, best first; all of them (filtered) for an empty query. */
export function search(catalogue: ModelCatalogue, options: ModelQuery = {}): ModelEntry[] {
  const { category = null, source = null } = options
  const packNames = new Map(catalogue.packs.map((pack) => [pack.id, pack.name]))
  const kept = catalogue.models.filter(
    (entry) => (!category || entry.category === category) && (!source || entry.source === source),
  )
  const query = options.query ?? ''
  const ranked = rankEntries(kept, query, (entry) => fieldsOf(entry, packNames), options.positions)
  const lang = options.lang ?? 'en'
  if (ranked.length < 2 || !namesQuery(query, lang)) return ranked
  return namesFirst(ranked, query, namesOf(catalogue.models), lang)
}

/** each model list's names index (its names in the interface language and English) */
const namesIndexes = new WeakMap<readonly ModelEntry[], NamesIndex<ModelEntry>>()

function namesOf(models: readonly ModelEntry[]): NamesIndex<ModelEntry> {
  let index = namesIndexes.get(models)
  if (!index)
    namesIndexes.set(
      models,
      (index = namesIndex(models.map((entry) => [entry, [entry.name, entry.en?.name ?? '']]))),
    )
  return index
}
