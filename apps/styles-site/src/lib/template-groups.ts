// SPDX-License-Identifier: Apache-2.0
// Templates in this style, grouped (docs/spec/styles-site.md, Style page): a style with more
// than ten templates shows them by category, each group in the app gallery's default order.
import { rankByLanguage } from '../../../../packages/artboard/src/utils/lang'

/** a style with no more templates than this keeps one list */
export const GROUPED_ABOVE = 10
/** a group shows this many templates at most (owner, 2026-11-02) */
export const GROUP_SIZE = 5

interface Card {
  id: string
  category: string
  /** the template's own language ('und' or none: language-neutral) */
  lang?: string
  /** its place in the catalogue's order (newest first, ties by file name) */
  at: number
}

interface TemplateGroup<T extends Card> {
  category: string
  /** all of the category's templates in the style */
  count: number
  /** the first `GROUP_SIZE` of them */
  cards: T[]
}

/**
 * The app gallery's default order for the page's language (`rankByLanguage`): templates in
 * the page's language first (its base subtag, so zh-TW reads zh), then language-neutral ones,
 * then the rest, each tier in the catalogue's order.
 */
export const galleryOrder = <T extends Card>(cards: readonly T[], lang: string): T[] =>
  rankByLanguage(
    [...cards].sort((a, b) => a.at - b.at),
    lang,
  )

/**
 * The groups of a style with more than `GROUPED_ABOVE` templates, one per category, the
 * largest first (ties by category id), each with its first `GROUP_SIZE` in the gallery's
 * order; undefined for a style with no more (it keeps one list).
 */
export function templateGroups<T extends Card>(
  cards: readonly T[],
  lang: string,
): TemplateGroup<T>[] | undefined {
  if (cards.length <= GROUPED_ABOVE) return undefined
  const by = new Map<string, T[]>()
  for (const card of galleryOrder(cards, lang)) {
    let list = by.get(card.category)
    if (!list) by.set(card.category, (list = []))
    list.push(card)
  }
  return [...by]
    .map(([category, list]) => ({
      category,
      count: list.length,
      cards: list.slice(0, GROUP_SIZE),
    }))
    .sort(
      (a, b) =>
        b.count - a.count || (a.category < b.category ? -1 : a.category > b.category ? 1 : 0),
    )
}
