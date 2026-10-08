// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { TemplateMeta } from '../types'
import { rankByLanguage } from '../utils/lang'

/**
 * Homepage shelf picks. Hand-picked ids first, then a deterministic preference:
 * visitor's language with artwork → visitor's language ready to edit (no empty
 * photo frames) → any language with artwork → ready to edit → anything.
 */
export function pickShelf(
  index: TemplateMeta[],
  opts: { category: string; count: number; locale: string; curated?: string[] },
): TemplateMeta[] {
  const pool = index.filter((t) => t.category === opts.category)
  const byId = new Map(pool.map((t) => [t.id, t]))
  const picks: TemplateMeta[] = []
  const used = new Set<string>()
  const take = (t: TemplateMeta | undefined) => {
    if (!t || used.has(t.id) || picks.length >= opts.count) return
    used.add(t.id)
    picks.push(t)
  }
  for (const id of opts.curated ?? []) take(byId.get(id))
  const want = opts.locale.split('-')[0]
  const ranked = rankByLanguage(pool, opts.locale)
  const passes: ((t: TemplateMeta) => boolean)[] = [
    (t) => t.lang === want && (t.images ?? 0) > 0,
    (t) => t.lang === want && !t.photos,
    (t) => (t.images ?? 0) > 0,
    (t) => !t.photos,
    () => true,
  ]
  for (const ok of passes) for (const t of ranked) if (ok(t)) take(t)
  return picks
}

export function pickOnePerCategory(
  index: TemplateMeta[],
  opts: { categories: string[]; locale: string; curated?: string[] },
): TemplateMeta[] {
  return opts.categories
    .map(
      (category) =>
        pickShelf(index, { category, count: 1, locale: opts.locale, curated: opts.curated })[0],
    )
    .filter((t): t is TemplateMeta => !!t)
}
