// SPDX-License-Identifier: Apache-2.0
// Templates in this style, grouped (docs/spec/styles-site.md, Style page): by category, in a
// fixed category order, the categories with one template together in a last group, each group
// in the app gallery's default order.
// TODO(arch): use @gladoffice/artboard exports after the Tailwind merge (check-imports)
import { rankByLanguage } from '../../../../packages/artboard/src/utils/lang'
import type { SiteLang, TemplateCard } from './types'

/** The name in the page language, else the catalogue's English base name. */
export const templateName = (t: Pick<TemplateCard, 'name' | 'names'>, lang: SiteLang) =>
  t.names[lang] ?? t.name

/** a group shows this many templates at most (owner, 2026-11-02)... */
const GROUP_SIZE = 5
/** ...but presentation and website show this many (owner, 2026-11-02) */
const WIDE_GROUP_SIZE = 10
const WIDE_GROUPS: ReadonlySet<string> = new Set(['presentation', 'website'])

/** the most templates the group of `category` shows */
export const groupSize = (category: string) =>
  WIDE_GROUPS.has(category) ? WIDE_GROUP_SIZE : GROUP_SIZE

/**
 * The order of the groups, by category id (docs/spec/styles-site.md, Style page). A category
 * not listed comes after these, by id.
 */
export const CATEGORY_ORDER: readonly string[] = [
  // the owner's order (2026-11-02)
  'presentation',
  'website',
  'mobile-app',
  'flyer',
  'resume',
  'invitation',
  'infographic',
  'poster',
  'business-card',
  'certificate',
  'social-post',
  'social-story',
  // then other social and video formats
  'youtube-thumbnail',
  'mobile-video',
  'video',
  'banner',
  'quote',
  'announcement',
  'photo-collage',
  'email',
  // then print and office
  'doc',
  'letterhead',
  'newsletter',
  'brochure',
  'menu',
  'card',
  'calendar',
  'planner',
  'worksheet',
  'whiteboard',
  // then brand
  'logo',
]

/** a category's place in `CATEGORY_ORDER`; unlisted ones after them all */
const rank = (category: string) => {
  const at = CATEGORY_ORDER.indexOf(category)
  return at < 0 ? CATEGORY_ORDER.length : at
}

interface Card {
  id: string
  category: string
  /** the template's own language ('und' or none: language-neutral) */
  lang?: string
  /** its place in the catalogue's order (newest first, ties by file name) */
  at: number
}

interface TemplateGroup<T extends Card> {
  /** the category; undefined for the last group, "Other": the categories with one template */
  category?: string
  /** all of the group's templates in the style */
  count: number
  /** the first `groupSize(category)` of them (`GROUP_SIZE` for Other) */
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
 * The groups of a style's templates (owner, 2026-11-02): one per category with two or more, in
 * `CATEGORY_ORDER` (unlisted categories last, by id), then one group, Other, of the templates
 * whose category has only that one; each with its first `groupSize` (Other `GROUP_SIZE`) in
 * the gallery's order. Undefined when no category has two: the style keeps one list.
 */
export function templateGroups<T extends Card>(
  cards: readonly T[],
  lang: string,
): TemplateGroup<T>[] | undefined {
  const by = new Map<string, T[]>()
  const ordered = galleryOrder(cards, lang)
  for (const card of ordered) {
    let list = by.get(card.category)
    if (!list) by.set(card.category, (list = []))
    list.push(card)
  }
  const groups: TemplateGroup<T>[] = [...by]
    .filter(([, list]) => list.length > 1)
    .map(([category, list]) => ({
      category,
      count: list.length,
      cards: list.slice(0, groupSize(category)),
    }))
    .sort(
      (a, b) =>
        rank(a.category!) - rank(b.category!) ||
        (a.category! < b.category! ? -1 : a.category! > b.category! ? 1 : 0),
    )
  if (groups.length === 0) return undefined
  const singles = ordered.filter((card) => by.get(card.category)!.length === 1)
  if (singles.length > 0)
    groups.push({ count: singles.length, cards: singles.slice(0, GROUP_SIZE) })
  return groups
}
