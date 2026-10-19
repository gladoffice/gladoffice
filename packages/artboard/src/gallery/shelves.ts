// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
// Modified by GladOffice.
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

/** Days from 1970-01-01 to `date`'s local calendar date: the Home strip's day number. */
export function dayNumber(date: Date): number {
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000)
}

/**
 * One template per category for the Home strip (docs/spec/shell.md, Home › Templates ›
 * Home strip). With `pool` above 1, each category takes turns among its best `pool`
 * templates (`pickShelf`, curated ids first), one a day: the category at position `i`
 * shows entry `(day + i) mod pool size` for the local date of `date` (default: now), so
 * the picks are the same all day and neighbouring categories are a step apart.
 */
export function pickOnePerCategory(
  index: TemplateMeta[],
  opts: { categories: string[]; locale: string; curated?: string[]; pool?: number; date?: Date },
): TemplateMeta[] {
  const count = opts.pool ?? 1
  const day = count > 1 ? dayNumber(opts.date ?? new Date()) : 0
  return opts.categories
    .map((category, i) => {
      const pool = pickShelf(index, { category, count, locale: opts.locale, curated: opts.curated })
      // a date before 1970 counts back from the end of the pool
      return pool[(((day + i) % pool.length) + pool.length) % pool.length]
    })
    .filter((t): t is TemplateMeta => !!t)
}
