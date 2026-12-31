// SPDX-License-Identifier: Apache-2.0
// Which slot of a template page each content element takes (docs/spec/template-semantics.md,
// Keeping content; docs/spec/ai.md, An entry stays together and Reading order).
import { firstStrongDir } from '@gladoffice/platform/text-direction'
import type { ElementRole, SectionKind } from '../roles'
import { isOwn, type ContentCollection, type ContentItem, type ContentText } from './content'
import { itemSlots, type Box, type Slot } from './infer'

/**
 * The slot roles a content role may take, best first: a related role counts a little
 * less when a layout is chosen.
 */
const CHAINS: Partial<Record<ElementRole, ElementRole[]>> = {
  title: ['title', 'heading'],
  subtitle: ['subtitle', 'heading', 'eyebrow', 'label', 'body'],
  heading: ['heading', 'subtitle', 'label', 'body'],
  eyebrow: ['eyebrow', 'label', 'subtitle'],
  body: ['body', 'list', 'quote', 'caption', 'label'],
  list: ['list', 'body', 'label'],
  quote: ['quote', 'body'],
  attribution: ['attribution', 'caption', 'label'],
  label: ['label', 'caption', 'stat-label', 'subtitle', 'heading', 'body'],
  caption: ['caption', 'label', 'body'],
  nav: ['nav', 'label'],
  price: ['price', 'stat', 'label'],
  picture: ['picture'],
  table: ['table', 'picture'],
  chart: ['chart', 'picture'],
  video: ['video', 'picture'],
  collection: ['collection'],
}

/** plain text slots, any of which the user's own text takes before it leaves the page */
const PLAIN: ElementRole[] = ['label', 'caption', 'body', 'subtitle', 'heading', 'list', 'eyebrow']

function chainOf(item: ContentItem, keep = false): ElementRole[] {
  const text = item.kind === 'text'
  const chain = CHAINS[item.role] ?? (text ? [item.role, 'label', 'body'] : [item.role])
  return keep && text ? [...new Set([...chain, ...PLAIN])] : chain
}

/** the page's own texts: never in one of its cards */
const PAGE_TEXT = new Set<ElementRole>(['title', 'subtitle', 'eyebrow'])

/** the slot can hold the item; to `keep` it, a collection only with every part of its items */
function fits(item: ContentItem, slot: Slot, keep = false): boolean {
  switch (item.kind) {
    case 'text':
      return slot.el.type === 'text' && !(slot.card && PAGE_TEXT.has(item.role))
    case 'picture':
      return slot.el.type === 'image'
    case 'collection':
      if (!slot.items?.length || !keep) return !!slot.items?.length
      return item.items.every((parts, i) => {
        const card = slot.items![i] ?? slot.items![0]!
        const places = itemSlots(card, slot.box, 'template', slot.box)
        return !assign(parts.filter(isOwn), places, undefined, true).rest.length
      })
    case 'object':
      return slot.el.type !== 'text' && slot.el.type !== 'group'
  }
}

/** a collection with no slot: its items' text as a list, their pictures and objects loose */
function flatten(c: ContentCollection): ContentItem[] {
  const paragraphs = c.items
    .map((parts) =>
      parts
        .filter((p): p is ContentText => p.kind === 'text')
        .flatMap((p, i) => [
          ...(i ? [{ text: ' — ' }] : []),
          ...p.paragraphs.flatMap((q, j) => [...(j ? [{ text: ' ' }] : []), ...q.runs]),
        ]),
    )
    .filter((runs) => runs.length)
    .map((runs) => ({ runs }))
  const rest = c.items.flat().filter((p) => p.kind !== 'text')
  const list: ContentText[] = paragraphs.length
    ? [
        {
          kind: 'text',
          role: 'list',
          box: c.box,
          paragraphs,
          text: paragraphs.map((p) => p.runs.map((r) => r.text).join('')).join('\n'),
          list: { style: 'bullet' },
        },
      ]
    : []
  return [...list, ...rest]
}

const across = (a: Box, b: Box) => Math.max(0, a.x - b.x - b.width, b.x - a.x - a.width)
const down = (a: Box, b: Box) => Math.max(0, a.y - b.y - b.height, b.y - a.y - a.height)
const apart = (a: Box, b: Box) => Math.hypot(across(a, b), down(a, b))

/** on one line: touching rows are two */
const level = (a: Box, b: Box) =>
  Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) >
  0.25 * Math.min(a.height, b.height)

/**
 * `a` is read before `b`: above it and not in a later column, or on its line and nearer to
 * where a line begins (`rtl`: the right)
 */
const before = (a: Box, b: Box, rtl: boolean) => {
  const later = across(a, b) > 0 && a.x > b.x !== rtl
  return !later && (a.y + a.height <= b.y + b.height * 0.25 || (level(a, b) && across(a, b) > 0))
}

interface Assignment {
  /** content, slot, and how far down the content's role chain the slot's role was (0: same) */
  pairs: [ContentItem, Slot, number][]
  rest: ContentItem[]
}

/**
 * What putting the text in the slot, with `room` px of height, costs: nothing while it fits
 * (about), more the further it would shrink, at most 6 (less than losing it to the notes).
 */
export function overflowCost(item: ContentItem, { el }: Slot, room: number): number {
  if (item.kind !== 'text' || el.type !== 'text') return 0
  const size = el.fontSize || 16
  const lines = Math.max(1, Math.floor(room / (size * (el.lineHeight || 1.2))))
  const perLine = Math.max(1, el.width / (size * 0.5))
  const need = item.text.split('\n').reduce((n, l) => n + Math.max(1, l.length / perLine), 0)
  return need > lines ? Math.min(6, 4 * Math.log2(need / lines)) : 0
}

/**
 * Content into slots: what was in a website band goes first to the template's band of the same
 * kind; then each item, in reading order, takes the first free slot of its best role; with `room` (each text slot's height to fill), a text takes a slot further down
 * its role chain when that saves it a large shrink. To `keep` a user's elements, each is
 * placed whole or not at all, and no text but the title in a slot half too small for it.
 */
export function assign(
  items: ContentItem[],
  slots: Slot[],
  room?: (slot: Slot) => number,
  keep = false,
): Assignment {
  const used = new Set<Slot>()
  const pairs: Assignment['pairs'] = []
  const rest: ContentItem[] = []
  // with entries (cards) in the content, the page's other texts stay out of the cards
  // and an entry's texts try the cards first
  const entries = items.some((item) => item.kind === 'text' && item.card)
  const cardsFirst = [...slots].sort((a, b) => Number(!a.card) - Number(!b.card))
  // while the page has a card slot of a role, an entry's text takes no other slot of it
  const inCards = (role: ElementRole, only?: SectionKind) =>
    slots.some((s) => s.card && s.role === role && (!only || s.section === only))
  const dirs = slots.map(({ el }) => (el.type === 'text' ? firstStrongDir(el.text) : null))
  const rtl = dirs.filter((d) => d === 'rtl').length > dirs.filter((d) => d === 'ltr').length
  /** the first text of each entry placed: a later entry never goes above one */
  const leads: Slot[] = []
  /** another entry has the card: a second one takes only its slot of the very role */
  const taken = (slot: Slot, card: Box) =>
    !!slot.card &&
    pairs.some(([o, s]) => s.card === slot.card && o.kind === 'text' && o.card && o.card !== card)
  const place = (item: ContentItem, only?: SectionKind): boolean => {
    const card = item.kind === 'text' && item.card
    if (card) {
      const mates = pairs.filter(([other]) => other.kind === 'text' && other.card === card)
      if (mates.length) return placeWithMates(item as ContentText, mates, only)
      // no text without its heading
      if (!keep && rest.some((o) => o.kind === 'text' && o.card === card)) return false
    }
    const order = card ? cardsFirst : slots
    let best: { slot: Slot; rank: number; cost: number } | null = null
    const related = chainOf(item).length
    for (const [rank, role] of chainOf(
      item,
      keep || (!!card && (item.role === 'heading' || item.role === 'body')),
    ).entries()) {
      if ((best || only) && rank >= related) break
      // a text looks for room in the first free card only: entries fill cards in order
      let first: Box | undefined
      for (const slot of order) {
        if (used.has(slot) || slot.role !== role || !fits(item, slot, keep)) continue
        if (only && slot.section !== only) continue
        if (entries && !card && slot.card) continue
        if (card && !slot.card && inCards(role, only)) continue
        if (card && !keep) {
          if (leads.some((l) => before(slot.card ?? slot.box, l.card ?? l.box, rtl))) continue
          if (rank && taken(slot, card)) continue
        }
        if (first && slot.card && slot.card !== first) continue
        first ??= slot.card
        const over = room ? overflowCost(item, slot, room(slot)) : 0
        if (keep && over >= 4 && item.role !== 'title') continue
        const cost = rank + over
        if (!best || cost < best.cost) best = { slot, rank, cost }
        // without room, or when it fits, the first slot of a role is the one
        if (!room || cost === rank) break
      }
      if (best && (!room || best.cost <= rank)) break
    }
    if (!best) return false
    used.add(best.slot)
    pairs.push([item, best.slot, best.rank])
    if (card) leads.push(best.slot)
    return true
  }
  /**
   * An entry's next text (docs/spec/ai.md, An entry stays together): a free slot in its
   * mates' card, else the nearest free slot of its chain, best role first and not a role
   * the entry already took while another is free. No text goes above its entry's heading,
   * or to a slot that stands as near to another one's. A body with no slot joins the entry's
   * first text as a new paragraph, any other text has no slot.
   */
  function placeWithMates(
    item: ContentText,
    mates: Assignment['pairs'],
    only?: SectionKind,
  ): boolean {
    const chain = chainOf(item, keep && !only)
    const home = mates.find(([, s]) => s.card)?.[1].card
    const lead = mates[0]!
    const strays = (s: Slot) =>
      !keep &&
      lead[0].role !== 'stat' &&
      (before(s.box, lead[1].box, rtl) ||
        (!home &&
          slots.some(
            (o) =>
              o.role === lead[1].role &&
              o !== s &&
              o !== lead[1] &&
              !(across(s.box, lead[1].box) === 0 && before(s.box, o.box, rtl)) &&
              apart(s.box, o.box) - (level(s.box, lead[1].box) ? 0 : 1) < apart(s.box, lead[1].box),
          )))
    const free = slots.filter(
      (s) =>
        !used.has(s) &&
        chain.includes(s.role) &&
        fits(item, s) &&
        (!only || s.section === only) &&
        (home ? s.card === home : !s.card) &&
        !strays(s),
    )
    const roles = new Set(mates.map(([, s]) => s.role))
    const others = free.filter((s) => !roles.has(s.role))
    const centre = (b: Box) => [b.x + b.width / 2, b.y + b.height / 2] as const
    const near = (s: Slot) =>
      Math.min(
        ...mates.map(([, m]) => {
          const [[x, y], [mx, my]] = [centre(s.box), centre(m.box)]
          return Math.hypot(x - mx, y - my)
        }),
      )
    const rank = (s: Slot) => chain.indexOf(s.role)
    const best = (others.length ? others : free).reduce<Slot | undefined>(
      (a, s) => (!a || rank(s) < rank(a) || (rank(s) === rank(a) && near(s) < near(a)) ? s : a),
      undefined,
    )
    if (best) {
      used.add(best)
      pairs.push([item, best, rank(best)])
      return true
    }
    // only a description joins: a price or figure never runs into the name
    const joins =
      !keep &&
      (item.role === 'body' ||
        (item.role === 'stat-label' && !slots.some((s) => s.role === 'stat')))
    if (!joins) return false
    const text = lead[0] as ContentText
    pairs[pairs.indexOf(lead)] = [
      {
        ...text,
        paragraphs: [...text.paragraphs, ...item.paragraphs],
        text: `${text.text}\n${item.text}`,
      },
      lead[1],
      lead[2],
    ]
    return true
  }
  const settled = new Set(items.filter((item) => item.section && place(item, item.section)))
  for (const item of items) {
    if (settled.has(item) || place(item)) continue
    if (item.kind === 'collection' && !keep) {
      for (const part of flatten(item)) if (!place(part)) rest.push(part)
    } else rest.push(item)
  }
  return { pairs, rest }
}
