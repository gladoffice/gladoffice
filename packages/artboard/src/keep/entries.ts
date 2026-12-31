// SPDX-License-Identifier: Apache-2.0
// How many entries a page holds (docs/spec/ai.md, Several layouts for one page role): a
// template's page for three cards, its page for five. Counted from the slots, never stored.
import type { ElementRole } from '../roles'
import type { Template } from '../types'
import type { ContentItem } from './content'
import { itemSlots, pageRoles, type Box, type Slot } from './infer'

/** each list of write_content: the role its entries start with, and the one beside it */
const KINDS = {
  items: ['heading', 'body'],
  stats: ['stat', 'stat-label'],
  people: ['name', 'role-title'],
} as const satisfies Record<string, readonly [ElementRole, ElementRole]>

/** the lists with two entries or more */
export type EntryCounts = Partial<Record<keyof typeof KINDS, number>>

interface Part {
  role: ElementRole
  card?: Box
  /** a collection's items, by the roles in each */
  items?: ElementRole[][]
}

function count(parts: Part[]): EntryCounts {
  const out: EntryCounts = {}
  for (const [kind, [lead, beside]] of Object.entries(KINDS)) {
    const leads = parts.filter((p) => p.role === lead)
    const cards = new Set(leads.flatMap((p) => p.card ?? [])).size
    // without cards, a heading over the whole page has no text of its own beside it
    const others = parts.filter((p) => p.role === beside).length
    const loose = others > 1 ? Math.min(leads.length, others) : leads.length
    const listed = parts.map((p) => p.items?.filter((roles) => roles.includes(lead)).length ?? 0)
    const n = Math.max(cards || loose, ...listed)
    if (n > 1) out[kind as keyof typeof KINDS] = n
  }
  return out
}

export const slotEntries = (slots: Slot[]): EntryCounts =>
  count(
    slots.map(({ role, card, items, box }) => ({
      role,
      card,
      items: items?.map((g) => itemSlots(g, box, 'template', box).map((s) => s.role)),
    })),
  )

export const contentEntries = (items: ContentItem[]): EntryCounts =>
  count(
    items.map((item) => ({
      role: item.role,
      ...(item.kind === 'text' ? { card: item.card } : {}),
      ...(item.kind === 'collection'
        ? { items: item.items.map((parts) => parts.map((p) => p.role)) }
        : {}),
    })),
  )

/** each page's entries, null where it holds no list */
export const templateEntries = (
  template: Pick<Template, 'pages' | 'width' | 'height'>,
): (EntryCounts | null)[] =>
  template.pages.map((page, i, all) => {
    const counts = slotEntries(pageRoles(page, template, 'template', i, all.length).slots)
    return Object.keys(counts).length ? counts : null
  })

/** the page is made for just as many entries as the content has */
export function sameEntries(content: EntryCounts, page: EntryCounts): boolean {
  const lists = Object.entries(content)
  return !!lists.length && lists.every(([kind, n]) => page[kind as keyof EntryCounts] === n)
}
