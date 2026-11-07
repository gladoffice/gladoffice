// SPDX-License-Identifier: Apache-2.0
// From the design editor (same author as GladOffice); see NOTICE.
// Modified by GladOffice.
import type { TemplateMeta } from '../types'

/** FNV-1a 32-bit of an id: the fixed pseudo-random order within a tier. */
function idHash(id: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193) >>> 0
  return hash
}

/**
 * Homepage shelf picks (docs/spec/shell.md, Home › Templates › Home strip): thirteen
 * tiers, each in id-hash order. Featured (curated ids), with artwork, ready to edit (no
 * empty photo frames); new before old (an author ending in " O"); the visitor's
 * language before any; then everything else. The same order as `shelfPool`
 * (packages/templates/scripts/shelf-core.mjs).
 */
export function pickShelf(
  index: TemplateMeta[],
  opts: { category: string; count: number; locale: string; curated?: string[] },
): TemplateMeta[] {
  const want = opts.locale.split('-')[0]
  const featured = new Set(opts.curated)
  const tier = (t: TemplateMeta) => {
    const kind = featured.has(t.id) ? 0 : (t.images ?? 0) > 0 ? 1 : !t.photos ? 2 : -1
    if (kind < 0) return 12
    return (t.lang === want ? 0 : 6) + (t.author?.endsWith(' O') ? 3 : 0) + kind
  }
  return index
    .filter((t) => t.category === opts.category)
    .map((t) => ({ t, tier: tier(t), hash: idHash(t.id) }))
    .sort(
      (a, b) =>
        a.tier - b.tier || a.hash - b.hash || (a.t.id < b.t.id ? -1 : a.t.id > b.t.id ? 1 : 0),
    )
    .slice(0, opts.count)
    .map(({ t }) => t)
}

/** Days from 1970-01-01 to `date`'s local calendar date: the Home strip's day number. */
export function dayNumber(date: Date): number {
  return Math.round(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000)
}

/**
 * One template per category for the Home strip (docs/spec/shell.md, Home › Templates ›
 * Home strip). With `pool` above 1, each category takes turns among its best `pool`
 * templates (`pickShelf`), one a day: the category at position `i`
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
