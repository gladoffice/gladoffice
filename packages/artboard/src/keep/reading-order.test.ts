// SPDX-License-Identifier: Apache-2.0
// The reading order of a template's slots against hand-labelled library pages
// (docs/spec/ai.md, Writing it out, Reading order): one test per layout family.
import { describe, expect, it } from 'vitest'
import { pageRoles } from './infer'
import { readingOrderPage, type ReadingOrderLabel } from './reading-order-fixtures'

const families = Object.entries(
  import.meta.glob<ReadingOrderLabel[]>('./fixtures/reading-order/*.json', {
    eager: true,
    import: 'default',
  }),
).map(([path, labels]) => [path.replace(/^.*\/|\.json$/g, ''), labels] as const)

/** whether every labelled role of the page reads as labelled */
function readsRight(l: ReadingOrderLabel): boolean {
  const size = { width: l.size[0], height: l.size[1] }
  const { slots } = pageRoles(readingOrderPage(l), size, 'template', 1, 3)
  return Object.entries(l.order).every(
    ([role, want]) =>
      slots
        .filter((s) => s.role === role)
        .map((s) => s.el.id)
        .join() === want.join(),
  )
}

describe('reading order matches the labelled template pages, one family at a time', () => {
  it('covers the layout families', () => {
    expect(families.map(([name]) => name).sort()).toEqual([
      'bento',
      'columns',
      'event-and-site-pages',
      'grids',
      'menus',
      'pricing',
      'right-to-left',
      'roadmaps',
      'staggered-stats-and-cards',
      'timelines',
      'zig-zag-teams',
    ])
  })

  // a known miss stays listed so that a rule which reads it right shows up here
  it.each(families)('%s', (_, labels) => {
    for (const l of labels)
      expect(readsRight(l), `${l.template} page ${l.page} (${l.layout})`).toBe(!l.miss)
  })
})
