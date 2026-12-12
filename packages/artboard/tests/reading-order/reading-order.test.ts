// SPDX-License-Identifier: Apache-2.0
// The reading order of a template's slots against hand-labelled library pages
// (docs/spec/ai.md, Writing it out, Reading order): one test per layout family.
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { pageRoles } from '../../src/keep/infer'
import type { ElementRole } from '../../src/roles'
import type { CanvasElement, Template } from '../../src/types'
import { createGroup, createText } from '../../src/utils/factory'
import { readsOtherwise } from '../../tools/reading-order-score'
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

// the scorer replays the old rule over all slots at once; sorting each role alone
// missed these pages
it.each([
  ['presentation-preorder-edition-g34118', 'calendar'],
  ['presentation-lagoon-loom-dive-g34223', 'stages'],
])('the reading-order scorer counts %s page %s as read in another order', (id, pageId) => {
  const file = new URL(`../../../templates/templates/${id}.json`, import.meta.url)
  const t = JSON.parse(readFileSync(file, 'utf8')) as Template
  expect(
    readsOtherwise(
      t,
      t.pages.findIndex((q) => q.id === pageId),
    ),
  ).toBe(true)
})

// pages `reading-order-score.ts numbered` listed whose cards were written out of their
// numbers' order, fixed in the template data
describe('the numbered cards of library pages read in their numbers’ order', () => {
  const two = (n: number) => Array.from({ length: n }, (_, i) => String(i + 1).padStart(2, '0'))
  it.each([
    ['presentation-a-cooler-lace-g32652', 'p7', two(3)],
    ['website-small-good-wellington-g33551', 'plan', ['1', '2', '3']],
    ['website-talat-noi-herbal-steam-g30647', 'herbs', two(9)],
    ['website-tamarind-court-common-ground-g30477', 'spaces', two(12).map((n) => String(+n))],
    ['website-after-the-pour-g32214', 'menu', two(6)],
    ['website-casa-sombra-black-cats-g33655', 'care', two(4)],
  ] as const)('%s page %s', (id, pageId, want) => {
    const file = new URL(`../../../templates/templates/${id}.json`, import.meta.url)
    const t = JSON.parse(readFileSync(file, 'utf8')) as Template
    const p = t.pages.findIndex((page) => page.id === pageId)
    const size = { width: t.width, height: t.height }
    const { slots } = pageRoles(t.pages[p]!, size, 'template', p, t.pages.length)
    const labels = slots
      .filter((s) => s.role === 'label' && s.el.type === 'text')
      .map((s) => (s.el.type === 'text' ? s.el.text.trim() : ''))
    expect(labels).toEqual(want)
  })

  // written 1…n, but a step sits wholly above the one before it, so geometry alone
  // would read 2 1 3 4; each page's numbered cards carry the other roles with them
  const ids = (prefix: string, from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${from + i}`)
  it.each([
    [
      'presentation-kenya-moving-stories-g10517',
      'p4',
      { label: ids('number-', 0, 3), location: ids('location-', 0, 3) },
    ],
    [
      'presentation-quiet-first-step-g34221',
      'kata',
      {
        label: ids('move-number-', 1, 4),
        body: ['kata-lead', ...ids('move-label-', 1, 4), 'kata-guidance'],
      },
    ],
    ['presentation-family-table-kit-g10405', 'place', { label: ids('map-zone-', 1, 4) }],
  ] as const)(
    'numbered cards read in their numbers’ order whatever the geometry: %s page %s',
    (id, pageId, want) => {
      const file = new URL(`../../../templates/templates/${id}.json`, import.meta.url)
      const t = JSON.parse(readFileSync(file, 'utf8')) as Template
      const p = t.pages.findIndex((q) => q.id === pageId)
      const size = { width: t.width, height: t.height }
      const { slots } = pageRoles(t.pages[p]!, size, 'template', p, t.pages.length)
      for (const [role, order] of Object.entries(want))
        expect(slots.filter((s) => s.role === role).map((s) => s.el.id)).toEqual(order)
    },
  )

  // cards in a row, each with the given number texts by role and a body
  const cards = (y: number, numbers: Record<string, string>[], body: string) =>
    numbers.map((n, i) =>
      createGroup({
        role: 'item',
        x: i * 300,
        y,
        width: 250,
        height: 200,
        children: [
          ...Object.entries(n).map(([role, text], k) =>
            createText({ role: role as ElementRole, text, x: k * 60, y: 0, width: 50, height: 40 }),
          ),
          createText({ role: 'body', text: `${body}${i}`, x: 0, y: 100, width: 250, height: 60 }),
        ],
      }),
    )
  const read = (elements: CanvasElement[]) => {
    const page = { id: 'p', background: '#ffffff', elements }
    const { slots } = pageRoles(page, { width: 1000, height: 1000 }, 'template', 1, 3)
    const out: Record<string, string[]> = {}
    for (const s of slots) if (s.el.type === 'text') (out[s.role] ??= []).push(s.el.text)
    return out
  }

  it('numbered cards read in their numbers’ order whatever the geometry: two sets on one page', () => {
    const got = read([
      ...cards(0, [{ label: '2' }, { label: '1' }, { label: '3' }], 'a'),
      ...cards(500, [{ stat: '2' }, { stat: '1' }, { stat: '3' }], 'b'),
    ])
    expect(got.label).toEqual(['1', '2', '3'])
    expect(got.stat).toEqual(['1', '2', '3'])
    expect(got.body).toEqual(['a1', 'a0', 'a2', 'b1', 'b0', 'b2'])
  })

  it('numbered cards that carry two numbers each keep the geometric rule', () => {
    const got = read(
      cards(
        0,
        [
          { label: '2', stat: '3' },
          { label: '1', stat: '2' },
          { label: '3', stat: '1' },
        ],
        'a',
      ),
    )
    expect(got.label).toEqual(['2', '1', '3'])
    expect(got.stat).toEqual(['3', '2', '1'])
  })

  it('numbered cards that already read n…1 stay a countdown', () => {
    const file = new URL(
      '../../../templates/templates/website-kopya-backup-day-cebu-g33801.json',
      import.meta.url,
    )
    const t = JSON.parse(readFileSync(file, 'utf8')) as Template
    const p = t.pages.findIndex((q) => q.id === 'home')
    const size = { width: t.width, height: t.height }
    const { slots } = pageRoles(t.pages[p]!, size, 'template', p, t.pages.length)
    const stats = slots.filter((s) => s.role === 'stat')
    expect(stats.map((s) => (s.el.type === 'text' ? s.el.text.trim() : ''))).toEqual([
      '3',
      '2',
      '1',
    ])
  })
})
