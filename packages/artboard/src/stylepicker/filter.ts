// SPDX-License-Identifier: Apache-2.0
// The picker's category tree and facet filters (docs/spec/editors.md, Style panel and
// picker), pure so they are tested without a DOM.
import type { StyleAxis, StyleCard, StyleFacetChoice } from './types'

export interface StyleFilter {
  /** a level-1 id (`painting`) or a level-2 one (`painting/oil`) */
  category?: string
  era?: string
  /** a region of `facetDefs().regions` */
  region?: StyleFacetChoice
  use?: string
  /** at most this complexity (1–5) */
  complexity?: number
  /** −2…2 per axis; 0 or absent: no filter; ±n: at least n towards that pole */
  temperament?: Partial<Record<StyleAxis, number>>
}

/** whether a filter narrows anything */
export function isFiltering(filter: StyleFilter): boolean {
  return (
    !!filter.category ||
    !!filter.era ||
    !!filter.region ||
    !!filter.use ||
    filter.complexity !== undefined ||
    Object.values(filter.temperament ?? {}).some((v) => !!v)
  )
}

function inCategory(card: StyleCard, category: string): boolean {
  return category.includes('/')
    ? card.category === category
    : card.category === category || card.category.startsWith(`${category}/`)
}

export function matchesFilter(card: StyleCard, filter: StyleFilter): boolean {
  const f = card.facets
  if (filter.category && !inCategory(card, filter.category)) return false
  if (filter.era && !f.era.includes(filter.era)) return false
  if (filter.use && !f.uses.includes(filter.use)) return false
  if (filter.region) {
    const wanted = [filter.region.id, ...(filter.region.codes ?? [])]
    if (!f.regions.some((r) => wanted.includes(r))) return false
  }
  if (filter.complexity !== undefined && f.complexity > filter.complexity) return false
  for (const [axis, want] of Object.entries(filter.temperament ?? {})) {
    if (!want) continue
    const have = f.temperament[axis as StyleAxis] ?? 0
    if (want > 0 ? have < want : have > want) return false
  }
  return true
}

/** the cards that pass, in their order */
export function filterCards(cards: StyleCard[], filter: StyleFilter): StyleCard[] {
  return isFiltering(filter) ? cards.filter((card) => matchesFilter(card, filter)) : cards
}
