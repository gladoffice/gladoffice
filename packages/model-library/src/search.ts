// SPDX-License-Identifier: Apache-2.0
/**
 * Searching the model library (docs/spec/scene3d.md, Model library): every word of the
 * query must match the start of a word of the name, a tag, the category or the pack name
 * (a word in a script without spaces matches anywhere); a localised entry's English name
 * and tags match as well as its own. Ranked name first, then tags, then
 * category and pack; ties keep the catalogue order. Filters by category and source.
 */
import type { ModelCatalogue, ModelCategory, ModelEntry, ModelSource } from './catalogue'

export interface ModelQuery {
  query?: string
  category?: ModelCategory | null
  source?: ModelSource | null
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

/** The models that match, best first; all of them (filtered) for an empty query. */
export function search(catalogue: ModelCatalogue, options: ModelQuery = {}): ModelEntry[] {
  const { category = null, source = null } = options
  const terms = [
    ...new Set(
      normalize(options.query ?? '')
        .split(' ')
        .filter(Boolean),
    ),
  ]
  const packNames = new Map(catalogue.packs.map((pack) => [pack.id, pack.name]))
  const scored: { entry: ModelEntry; score: number; order: number }[] = []
  catalogue.models.forEach((entry, order) => {
    if (category && entry.category !== category) return
    if (source && entry.source !== source) return
    const fields = terms.length ? fieldsOf(entry, packNames) : []
    let score = 0
    for (const term of terms) {
      const at = fields.findIndex((field) => matches(field, term))
      if (at < 0) return
      score += WEIGHTS[at]!
    }
    scored.push({ entry, score, order })
  })
  return scored.sort((a, b) => b.score - a.score || a.order - b.order).map((item) => item.entry)
}
