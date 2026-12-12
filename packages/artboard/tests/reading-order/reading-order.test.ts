// SPDX-License-Identifier: Apache-2.0
// The reading order of a template's slots against hand-labelled library pages
// (docs/spec/ai.md, Writing it out, Reading order): one test per layout family.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { pageRoles } from '../../src/keep/infer'
import type { Template } from '../../src/types'
import { readingOrderPage, type ReadingOrderLabel } from './fixtures'

const families = Object.entries(
  import.meta.glob<ReadingOrderLabel[]>('./fixtures/*.json', {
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

// pages `reading-order-score.ts numbered` listed whose cards were written out of their
// numbers' order, fixed in the template data
describe('the numbered cards of library pages read in their numbers’ order', () => {
  it.each([
    ['presentation-a-cooler-lace-g32652', 6],
    ['website-small-good-wellington-g33551', 2],
    ['website-talat-noi-herbal-steam-g30647', 2],
    ['website-tamarind-court-common-ground-g30477', 1],
    ['website-after-the-pour-g32214', 1],
    ['website-casa-sombra-black-cats-g33655', 1],
  ] as const)('%s page %i', (id, p) => {
    const file = new URL(`../../../templates/templates/${id}.json`, import.meta.url)
    const t = JSON.parse(readFileSync(file, 'utf8')) as Template
    const size = { width: t.width, height: t.height }
    const { slots } = pageRoles(t.pages[p]!, size, 'template', p, t.pages.length)
    const numbers = slots
      .filter((s) => s.role === 'label' && s.el.type === 'text')
      .map((s) => (s.el.type === 'text' ? parseInt(s.el.text, 10) : NaN))
    expect(numbers).toEqual(numbers.map((_, i) => i + 1))
  })
})
