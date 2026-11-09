// SPDX-License-Identifier: Apache-2.0
// The default order of the styles (docs/spec/styles-site.md, Browsing the styles; owner
// decisions, 2026-11-02 and 2026-11-09): the families take turns, one style each per round,
// in the taxonomy's family order; within a family by number of templates, most first, ties by
// id, A to Z. Home, its family view and the sub-category pages list them so, in every
// language. No imports, so the build's Node scripts load it as it is.

export function orderStyles<
  T extends { id: string; family: string; templates: readonly unknown[] },
>(styles: readonly T[], families: readonly string[] = []): T[] {
  const ranked = [...styles].sort(
    (a, b) => b.templates.length - a.templates.length || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  )
  // families in the given order, then any other, by id
  const rest = [...new Set(ranked.map((s) => s.family))].filter((f) => !families.includes(f)).sort()
  const queues = [...families, ...rest].map((f) => ranked.filter((s) => s.family === f))
  const out: T[] = []
  for (let round = 0; out.length < ranked.length; round++)
    for (const queue of queues) if (queue[round]) out.push(queue[round]!)
  return out
}
