// SPDX-License-Identifier: Apache-2.0
// The default order of the styles (docs/spec/styles-site.md, Browsing the styles; owner
// decisions, 2026-11-02 and 2026-11-09): the families take turns, one style each per round,
// in the taxonomy's order, and within a family its sub-categories take turns the same way;
// within a sub-category by number of templates, most first, ties by id, A to Z. Home, its
// family view and the sub-category pages list them so, in every language. No imports, so the
// build's Node scripts load it as it is.

/** `queues` merged one item per queue per round, a queue that has run out skipped */
function turns<T>(queues: readonly (readonly T[])[]): T[] {
  const out: T[] = []
  const total = queues.reduce((n, q) => n + q.length, 0)
  for (let round = 0; out.length < total; round++)
    for (const queue of queues) if (round < queue.length) out.push(queue[round]!)
  return out
}

/** `keys` in the given order, then any others, by id */
const inOrder = (keys: Iterable<string>, order: readonly string[]) => {
  const seen = [...new Set(keys)]
  const known = [...new Set(order)].filter((k) => seen.includes(k))
  return [...known, ...seen.filter((k) => !order.includes(k)).sort()]
}

/**
 * `categories`: the sub-categories as `family/sub`, in the taxonomy's order; the families'
 * order is the order they first appear in it.
 */
export function orderStyles<
  T extends { id: string; family: string; category: string; templates: readonly unknown[] },
>(styles: readonly T[], categories: readonly string[] = []): T[] {
  const ranked = [...styles].sort(
    (a, b) => b.templates.length - a.templates.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  )
  const families = inOrder(
    ranked.map((s) => s.family),
    categories.map((c) => c.split('/')[0]!),
  )
  return turns(
    families.map((family) => {
      const mine = ranked.filter((s) => s.family === family)
      return turns(
        inOrder(
          mine.map((s) => s.category),
          categories,
        ).map((category) => mine.filter((s) => s.category === category)),
      )
    }),
  )
}
