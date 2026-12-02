// SPDX-License-Identifier: Apache-2.0
import { normalize, queryWords, rankScore, TIER } from '@gladoffice/i18n/search-rank'
import type { TemplateMeta } from '../types'

type Named = Pick<TemplateMeta, 'id' | 'name' | 'i18n'>

/** a character outside printable ASCII */
const OTHER = /[^ -~]/
/** a character that normalizes to a Latin letter or digit: ASCII, accented, full-width */
const LATIN_LIKE = /[a-z0-9À-ɏḀ-ỿ０-９Ａ-Ｚａ-ｚ]/i

/** names normalized so far (a template's names are read again by every search) */
const normalized = new Map<string, string>()
const normalizedName = (name: string) => {
  let text = normalized.get(name)
  if (text === undefined) normalized.set(name, (text = normalize(name)))
  return text
}

/**
 * The best name tier of `meta` for the query (`q` normalized, `wanted` its required words),
 * or 0. Only a name holding every wanted word can reach a name tier, so a name that
 * cannot hold them is skipped before it is normalized: an ASCII name whose lower case lacks
 * one, or, for a query of ASCII words, a name without a Latin letter or digit.
 */
function nameTier(meta: Named, q: string, wanted: readonly string[], asciiQuery: boolean) {
  let best = 0
  const names = [meta.name]
  for (const entry of Object.values(meta.i18n ?? {})) if (entry.name) names.push(entry.name)
  for (const name of names) {
    if (!OTHER.test(name)) {
      const lower = name.toLowerCase()
      if (!wanted.every((word) => lower.includes(word))) continue
    } else if (asciiQuery && !LATIN_LIKE.test(name)) continue
    const score = rankScore(q, wanted, { name: normalizedName(name) })
    if (score > best) best = score
  }
  return best >= TIER.ALL_IN_NAME ? best : 0
}

/**
 * `ids` (a search's ranked results) with the templates the query names first
 * (docs/spec/editors/design.md, Templates › Names first): by the name tiers of the shared
 * ranking (`@gladoffice/i18n/search-rank`: the name is the query, starts with it, has a word
 * starting with each query word, or holds each one), a template's best name in any language
 * deciding; then the others. Each group keeps the order of `ids`; no id is added or dropped.
 */
export function namesFirst(
  ids: readonly string[],
  query: string,
  lang: string,
  metaOf: (id: string) => Named | undefined,
): string[] {
  const q = normalize(query)
  if (!q || ids.length < 2) return [...ids]
  const wanted = queryWords(query, lang)
  const asciiQuery = !OTHER.test(q)
  const tiers = ids.map((id) => {
    const meta = metaOf(id)
    return meta ? nameTier(meta, q, wanted, asciiQuery) : 0
  })
  if (!tiers.some(Boolean)) return [...ids]
  return ids
    .map((id, order) => ({ id, order, tier: tiers[order]! }))
    .sort((a, b) => b.tier - a.tier || a.order - b.order)
    .map(({ id }) => id)
}
