// SPDX-License-Identifier: Apache-2.0
// Filling a template page with a page's content (docs/spec/template-semantics.md, Keeping
// content): each content element takes the place and style of the template element with
// the same role, collections repeat the template's item design, text that does not fit
// shrinks, and what finds no slot is reported.
import type { ElementRole, SectionKind } from '../roles'
import { paragraphProps, setParagraphs, textParagraphs } from '../text/runs'
import type {
  CanvasElement,
  GroupElement,
  ImageElement,
  Page,
  TextElement,
  TextParagraph,
} from '../types'
import { elementAabb } from '../utils/geometry'
import { remapCtaBar, remapSync } from '../utils/pages'
import { clonePageWithNewIds, scaleInternals } from '../utils/resize'
import { sampleId } from '../utils/sample'
import { holdsContent } from '../utils/take-template'
import { scaleTable } from '../utils/table'
import {
  isOwn,
  motionOf,
  type ContentCollection,
  type Motion,
  type ContentItem,
  type ContentPicture,
  type ContentText,
} from './content'
import { shrinkStep, textHeight, wordsFit, type LineMeasurer } from './fit'
import { itemSlots, type Box, type PageRoles, type Slot } from './infer'
import { readable } from './rest'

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
  const place = (item: ContentItem, only?: SectionKind): boolean => {
    const card = item.kind === 'text' && item.card
    if (card) {
      const mates = pairs.filter(([other]) => other.kind === 'text' && other.card === card)
      if (mates.length) return placeWithMates(item as ContentText, mates, only)
    }
    const order = card ? cardsFirst : slots
    let best: { slot: Slot; rank: number; cost: number } | null = null
    const related = chainOf(item).length
    for (const [rank, role] of chainOf(item, keep).entries()) {
      if ((best || only) && rank >= related) break
      // a text looks for room in the first free card only: entries fill cards in order
      let first: Box | undefined
      for (const slot of order) {
        if (used.has(slot) || slot.role !== role || !fits(item, slot, keep)) continue
        if (only && slot.section !== only) continue
        if (entries && !card && slot.card) continue
        if (card && !slot.card && inCards(role, only)) continue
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
    return true
  }
  /**
   * An entry's next text (docs/spec/ai.md, An entry stays together): a free slot in its
   * mates' card, else the nearest free slot of its chain, best role first and not a role
   * the entry already took while another is free; a body whose card has no slot for it
   * joins the entry's first text as a new paragraph, any other text has no slot.
   */
  function placeWithMates(
    item: ContentText,
    mates: Assignment['pairs'],
    only?: SectionKind,
  ): boolean {
    const chain = chainOf(item, keep && !only)
    const home = mates.find(([, s]) => s.card)?.[1].card
    const free = slots.filter(
      (s) =>
        !used.has(s) &&
        chain.includes(s.role) &&
        fits(item, s) &&
        (!only || s.section === only) &&
        (home ? s.card === home : !s.card),
    )
    const taken = new Set(mates.map(([, s]) => s.role))
    const others = free.filter((s) => !taken.has(s.role))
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
    const first =
      home && item.role === 'body' && !keep
        ? mates.find(([, s]) => s.el.type === 'text')
        : undefined
    if (!first) return false
    const lead = first[0] as ContentText
    pairs[pairs.indexOf(first)] = [
      {
        ...lead,
        paragraphs: [...lead.paragraphs, ...item.paragraphs],
        text: `${lead.text}\n${item.text}`,
      },
      first[1],
      first[2],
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

/** an unused slot goes (sample text, data and collections) rather than staying */
export function dropsWhenUnused(slot: Slot): boolean {
  const { el } = slot
  if (el.type === 'text') return !el.placeholder
  if (el.type === 'image') return slot.role === 'picture' && !el.src
  return el.type !== 'group' || !!slot.items
}

/** holds more than decoration and form fields, at any depth */
const isFilled = (el: CanvasElement): boolean =>
  el.type === 'group'
    ? el.children.some(isFilled)
    : !/^(shape|line|form)$/.test(el.type) && holdsContent([el])

/** the groups of the list, at any depth, that hold content */
function contentGroups(list: CanvasElement[], out = new Set<CanvasElement>()): Set<CanvasElement> {
  for (const el of list)
    if (el.type === 'group') {
      if (isFilled(el)) out.add(el)
      contentGroups(el.children, out)
    }
  return out
}

/**
 * Remove the groups left without children, and those that held content and now hold only
 * decoration (a section's background band), innermost first.
 */
function pruneEmptyGroups(list: CanvasElement[], held: Set<CanvasElement>): void {
  for (let i = list.length - 1; i >= 0; i--) {
    const el = list[i]!
    if (el.type !== 'group') continue
    pruneEmptyGroups(el.children, held)
    if (!el.children.length || (held.has(el) && !isFilled(el))) {
      list.splice(i, 1)
      if (held.has(el) && isRuleUnder(list[i], el)) list.splice(i, 1)
    }
  }
}

/**
 * The divider drawn right after a row that went (a menu's rule under a dish): a plain
 * horizontal line, next in the stack, within the row's width and below it by less than the
 * row's height. A rule wider than the row or farther down belongs to something else and
 * stays, and so does a connector, an arrow or a line at an angle.
 */
function isRuleUnder(next: CanvasElement | undefined, row: GroupElement): boolean {
  if (next?.type !== 'line' || next.connector) return false
  if (next.rotation % 180 !== 0 || next.startCap !== 'none' || next.endCap !== 'none') return false
  const bottom = row.y + row.height
  return (
    next.x >= row.x - 2 &&
    next.x + next.width <= row.x + row.width + 2 &&
    next.y >= bottom - 2 &&
    next.y <= bottom + row.height
  )
}

function remove(list: CanvasElement[], el: CanvasElement) {
  const i = list.indexOf(el)
  if (i >= 0) list.splice(i, 1)
}

/**
 * The shape right behind a removed text that holds nothing else (a button, a tag): it
 * holds the text's box, is at most six times its area, and no other element's centre
 * lies on it.
 */
function removeBacking(list: CanvasElement[], text: TextElement) {
  const t = elementAabb(text)
  const holds = (b: Box, x: number, y: number) =>
    x >= b.x && x <= b.x + b.width && y >= b.y && y <= b.y + b.height
  for (const el of [...list]) {
    if (el.type !== 'shape' || el.master) continue
    const b = elementAabb(el)
    const around =
      b.x <= t.x + 2 &&
      b.y <= t.y + 2 &&
      b.x + b.width >= t.x + t.width - 2 &&
      b.y + b.height >= t.y + t.height - 2
    if (!around || b.width * b.height > 6 * t.width * t.height) continue
    const alone = list.every((o) => {
      if (o === el) return true
      const ob = elementAabb(o)
      return !holds(b, ob.x + ob.width / 2, ob.y + ob.height / 2)
    })
    if (alone) remove(list, el)
  }
}

/**
 * A sample portrait whose person was not given (a team of three on a page of four): an
 * unused picture with a name slot right under it that goes unused too.
 */
function portraitsOfNobody(slots: Slot[], used: Set<Slot>): Slot[] {
  const names = slots.filter((s) => s.role === 'name' && !used.has(s) && dropsWhenUnused(s))
  return slots.filter((p) => {
    if (used.has(p) || p.role !== 'picture' || p.el.type !== 'image') return false
    const a = p.box
    return names.some(({ box: n }) => {
      const across = Math.min(right(a), right(n)) - Math.max(a.x, n.x)
      return (
        across >= Math.min(a.width, n.width) * 0.5 &&
        n.y >= a.y + a.height * 0.5 &&
        n.y <= bottom(a) + a.height * 0.5
      )
    })
  })
}

/**
 * The shapes framing a removed picture, once its texts are gone too: half of each lies under
 * it or it is the card the picture sat on, and nothing but shapes is on it.
 */
function removeFrameShapes(list: CanvasElement[], at: Box) {
  const overlap = (b: Box) =>
    Math.max(0, Math.min(right(b), right(at)) - Math.max(b.x, at.x)) *
    Math.max(0, Math.min(bottom(b), bottom(at)) - Math.max(b.y, at.y))
  const [cx, cy] = [at.x + at.width / 2, at.y + at.height / 2]
  for (const el of [...list]) {
    if (el.type !== 'shape' || el.master) continue
    const b = elementAabb(el)
    // a ground or panel larger than a card stays, as for a text's backing
    const card =
      (!el.deco || el.deco === 'card') &&
      b.width * b.height <= 4 * at.width * at.height &&
      cx >= b.x &&
      cx <= right(b) &&
      cy >= b.y &&
      cy <= bottom(b)
    if (!card && overlap(b) < b.width * b.height * 0.5) continue
    const alone = list.every((o) => {
      if (o === el || o.type === 'shape') return true
      const ob = elementAabb(o)
      const [x, y] = [ob.x + ob.width / 2, ob.y + ob.height / 2]
      return !(x >= b.x && x <= right(b) && y >= b.y && y <= bottom(b))
    })
    if (alone) remove(list, el)
  }
}

/** what the filling did besides filling */
interface FillReport {
  /** content that found no slot */
  rest: ContentItem[]
  /** how much content found one */
  filled: number
  /** shrinking boxes the canvas checks once */
  fit: string[]
  /** template sections that held text and are left on the page with none */
  empty: { section: string; box: [number, number, number, number] }[]
  /** buttons given new text and no target, still on the template's page link */
  buttons: TextElement[]
}

const textOf = (el: CanvasElement): string | undefined =>
  el.type === 'text'
    ? el.text.trim() || undefined
    : el.type === 'group'
      ? el.children.map(textOf).find(Boolean)
      : undefined

/** the outermost sections (role `section`) with no text left that held some, and their sample text */
function emptySections(
  list: CanvasElement[],
  held: Map<CanvasElement, string>,
  origin = { x: 0, y: 0 },
): FillReport['empty'] {
  return list.flatMap((el) => {
    if (el.type !== 'group') return []
    const x = origin.x + el.x
    const y = origin.y + el.y
    const sample = held.get(el)
    if (sample !== undefined && !textOf(el))
      return [
        { section: sample, box: [x, y, el.width, el.height] as [number, number, number, number] },
      ]
    return emptySections(el.children, held, { x, y })
  })
}

/** each section (role `section`) that holds text, with its first text */
function sectionTexts(list: CanvasElement[], out = new Map<CanvasElement, string>()) {
  for (const el of list)
    if (el.type === 'group') {
      const t = el.role === 'section' ? textOf(el) : undefined
      if (t) out.set(el, t)
      sectionTexts(el.children, out)
    }
  return out
}

interface Context {
  page: { width: number; height: number }
  measurer?: LineMeasurer
  report: FillReport
  /** an unused text's backing shape (a button) goes with it (designs, websites, apps) */
  backings?: boolean
  /** the text copies of each original (shadows, outlines) */
  copies: Map<TextElement, Follower[]>
  /** the content each text slot took */
  filled: Map<TextElement, ContentText>
  /** the user's elements keep their ids and roles; else (write_content) text grows upward first */
  keep: boolean
  /** the page was not finished: slots nothing took show the template's samples */
  samples: boolean
  source: Page
  /** each slot's id, and that of the user's element now in it */
  ids: Map<string, string>
}

/** a text copy and where it sits against its original before filling */
interface Follower {
  copy: TextElement
  /** the list the copy sits in */
  list: CanvasElement[]
  dx: number
  dy: number
  dh: number
}

// ───────────────────────────── text

/** a text's look that stays when it was set by hand */
const HAND = /^(color|font(Family|Weight|Stretch|Variation)|italic|underline|strike)$/

export function fillText(el: TextElement, item: ContentText, page?: Page) {
  // the template's first sample paragraph sets the spacing and alignment
  const sample = textParagraphs(el)[0]
  const { spaceBefore, spaceAfter, align } = paragraphProps(
    sample as unknown as Record<string, unknown>,
    el,
  )
  const props = {
    ...(spaceBefore ? { spaceBefore } : {}),
    ...(spaceAfter ? { spaceAfter } : {}),
    ...(align ? { align } : {}),
  }
  const bold = el.fontWeight < 600 ? 700 : el.fontWeight
  const paragraphs: TextParagraph[] = item.paragraphs.map((p) => ({
    ...props,
    ...(p.level ? { level: p.level } : {}),
    ...(p.rtl ? { rtl: true } : {}),
    runs: p.runs.length
      ? p.runs.map((r) => ({
          text: r.text,
          ...(r.bold ? { fontWeight: bold } : {}),
          ...(r.italic ? { italic: true } : {}),
          ...(r.underline ? { underline: true } : {}),
          ...(r.href ? { href: r.href } : {}),
        }))
      : [{ text: '' }],
  }))
  delete el.paragraphs
  delete el.fontScale
  delete el.lnSpcReduction
  if (item.list) {
    el.listStyle = item.list.style
    if (item.list.numberStyle) el.numberStyle = item.list.numberStyle
    else delete el.numberStyle
    if (item.list.numberStart) el.numberStart = item.list.numberStart
    else delete el.numberStart
  } else if (el.listStyle && el.listStyle !== 'none' && item.paragraphs.length < 2)
    delete el.listStyle
  const { custom, ...was } = item.el ?? {}
  const hand = Object.entries(was).filter(([k]) => HAND.test(k) && custom?.includes(k))
  const { color } = el
  carry(el, Object.fromEntries(hand), custom)
  if (page && el.color !== color) el.color = readable(page, el, [el.color, color])
  // the template's own web, mail or phone link is sample content; links to its pages stay
  if (item.link) el.link = item.link
  else if (el.link && 'url' in el.link) delete el.link
  setParagraphs(el, paragraphs)
}

const right = (b: Box) => b.x + b.width
const bottom = (b: Box) => b.y + b.height

/**
 * The height a filled text box may take: a fixed box its own; a growing one down to the
 * next element below it, or the bottom of the panel it sits on (keeping the panel's top
 * padding), or `limit`.
 */
function roomFor(
  el: TextElement,
  list: CanvasElement[],
  limit: number,
  full: Box,
  ignore?: Set<CanvasElement>,
): number {
  if (el.autoHeight === false) return el.height
  const b = { x: el.x, y: el.y, width: el.width, height: el.height }
  const gap = el.fontSize * 0.3
  let floor = limit
  for (const o of list) {
    if (o === el || o.hidden || ignore?.has(o)) continue
    const ob = elementAabb(o)
    if (Math.min(right(ob), right(b)) - Math.max(ob.x, b.x) <= 0) continue
    const contains =
      ob.x <= b.x + 1 && ob.y <= b.y + 1 && right(ob) >= right(b) - 1 && bottom(ob) >= bottom(b) - 1
    if (contains) {
      // a background is no panel
      if (o.type === 'text' || ob.width * ob.height >= full.width * full.height * 0.9) continue
      floor = Math.min(floor, bottom(ob) - Math.min(b.y - ob.y, ob.height * 0.25))
    } else if (ob.y >= bottom(b) - 2) floor = Math.min(floor, ob.y - gap)
  }
  return Math.max(el.height, floor - b.y)
}

/**
 * How far a text box may grow upward (docs/spec/ai.md, Writing it out, Reflow): to the
 * element above it in its column, keeping 0.6 of its font size, inside a panel it sits
 * on (keeping a padding), never above 4 % of the page; 0 when something overlaps its top.
 */
function headroom(el: TextElement, list: CanvasElement[], page: { width: number; height: number }) {
  const b = { x: el.x, y: el.y, width: el.width, height: el.height }
  let ceiling = page.height * 0.04
  for (const o of list) {
    if (o === el || o.hidden) continue
    const ob = elementAabb(o)
    if (Math.min(right(ob), right(b)) - Math.max(ob.x, b.x) <= 0) continue
    const contains =
      ob.x <= b.x + 1 && ob.y <= b.y + 1 && right(ob) >= right(b) - 1 && bottom(ob) >= bottom(b) - 1
    if (contains) {
      // a background is no panel
      if (o.type === 'text' || ob.width * ob.height >= page.width * page.height * 0.9) continue
      ceiling = Math.max(ceiling, ob.y + Math.min(b.y - ob.y, el.fontSize))
    } else if (bottom(ob) <= b.y + 1) ceiling = Math.max(ceiling, bottom(ob) + el.fontSize * 0.6)
    else if (ob.y < b.y) return 0
  }
  return Math.max(0, b.y - ceiling)
}

/**
 * fit a filled box in its room: it grows while it fits (without `keep`, upward into free
 * space too), then shrinks
 */
function fitText(el: TextElement, room: number, ctx: Context, list?: CanvasElement[]) {
  const m = ctx.measurer
  if (!m) return
  delete el.fontScale
  delete el.lnSpcReduction
  const full = textHeight({ ...el, autofit: undefined }, m)
  if (full > room + 0.5 && !ctx.keep && list && !el.vertical) {
    const up = Math.min(headroom(el, list, ctx.page), full - room)
    if (up > 0) {
      el.y -= up
      if (el.autoHeight === false) el.height += up
      room += up
    }
  }
  const words = wordsFit(el, m)
  if (full <= room + 0.5 && words) {
    if (el.autoHeight !== false) el.height = Math.ceil(full)
    else if (el.autofit === 'shrink') ctx.report.fit.push(el.id)
    return
  }
  const growing = el.autoHeight !== false
  el.autoHeight = false
  el.height = room
  el.autofit = 'shrink'
  const step = shrinkStep(el, room, m)
  if (step) {
    el.fontScale = step.fontScale
    if (step.lnSpcReduction) el.lnSpcReduction = step.lnSpcReduction
  }
  // shrunk only so a word fits: a growing box keeps the height of its text
  if (growing && full <= room + 0.5) el.height = Math.ceil(textHeight(el, m))
  ctx.report.fit.push(el.id)
}

// ───────────────────────────── pictures and objects

/** the cover-fit crop that shows `focus` (fractions of the picture) as near the centre as it can */
export function coverCrop(
  frame: { width: number; height: number },
  aspect: number,
  focus: { x: number; y: number },
  zoom = 1,
): { cropX: number; cropY: number } {
  if (!aspect || !frame.width || !frame.height) return { cropX: 0.5, cropY: 0.5 }
  const wide = aspect > frame.width / frame.height
  const imgW = (wide ? frame.height * aspect : frame.width) * zoom
  const imgH = (wide ? frame.height : frame.width / aspect) * zoom
  const axis = (f: number, img: number, box: number) =>
    img - box > 0.5 ? Math.min(1, Math.max(0, (f * img - box / 2) / (img - box))) : 0.5
  return { cropX: axis(focus.x, imgW, frame.width), cropY: axis(focus.y, imgH, frame.height) }
}

function fillPicture(el: ImageElement, item: ContentPicture) {
  const src = item.el
  let aspect = src.naturalAspect ?? 0
  // a PowerPoint crop knows the picture's shape
  if (!aspect && src.stretch) {
    const { l, t, r, b } = src.stretch
    aspect = (src.width / (1 - l - r) / src.height) * (1 - t - b)
  }
  el.src = src.src
  if (src.picture) el.picture = src.picture
  else delete el.picture
  if (src.pictureOrigin) el.pictureOrigin = src.pictureOrigin
  else delete el.pictureOrigin
  if (src.alt === undefined) delete el.alt
  else el.alt = src.alt
  if (src.link || (el.link && 'url' in el.link)) el.link = src.link
  delete el.generated
  delete el.stretch
  if (aspect) el.naturalAspect = aspect
  else delete el.naturalAspect
  el.cropScale = item.zoom
  Object.assign(el, coverCrop(el, aspect, item.focus, item.zoom))
  // the look the user gave the picture by hand comes with it; otherwise the frame's stays
  const mine = new Set(src.custom ?? [])
  const own: Partial<Pick<ImageElement, 'filters' | 'recolor'>> = {}
  if (mine.has('filters')) own.filters = src.filters
  if (mine.has('recolor')) {
    if (src.recolor) own.recolor = src.recolor
    else delete el.recolor
  }
  carry(el, own, src.custom)
  takeMotion(el, motionOf(src))
}

/** set what the content brings on the element that receives it, with the custom marks of it */
function carry(el: CanvasElement, own: object, marks: string[] | undefined) {
  const keys = Object.keys(own)
  if (!keys.length) return
  Object.assign(el, JSON.parse(JSON.stringify(own)))
  const custom = new Set([...(el.custom ?? []), ...(marks ?? []).filter((k) => keys.includes(k))])
  if (custom.size) el.custom = [...custom]
}

/** animations the user set replace the slot's; otherwise the slot's stay */
function takeMotion(el: CanvasElement, motion: Motion | undefined) {
  if (!motion) return
  delete el.animation
  delete el.animations
  const { custom, ...effects } = motion
  carry(el, effects, custom)
}

/** a table, chart or video in a slot's box */
function fillObject(slot: Slot, obj: CanvasElement): CanvasElement {
  const { el } = slot
  const out = { ...JSON.parse(JSON.stringify(obj)), x: el.x, y: el.y, rotation: 0 } as CanvasElement
  out.width = el.width
  out.height = el.height
  if (out.type === 'table') scaleTable(out, el.width, el.height)
  const i = slot.list.indexOf(el)
  slot.list.splice(i, 1, out)
  return out
}

// ───────────────────────────── collections

const distinct = (vs: number[]) =>
  vs
    .slice()
    .sort((a, b) => a - b)
    .filter((v, i, all) => i === 0 || v - all[i - 1]! > 4)

/**
 * Where n items go in the template's grid (group coordinates) and the scale they take:
 * the template's own places first, then the grid continued, in one row when the
 * template is a row that the page has room to continue, scaled down to stay on the page.
 */
export function gridPlaces(
  items: Box[],
  n: number,
  room: { width: number; height: number },
): { places: { x: number; y: number }[]; scale: number } {
  if (n <= items.length)
    return { places: items.slice(0, n).map(({ x, y }) => ({ x, y })), scale: 1 }
  const xs = distinct(items.map((b) => b.x))
  const ys = distinct(items.map((b) => b.y))
  const { width: w, height: h } = items[0]!
  const px = xs.length > 1 ? xs[1]! - xs[0]! : w * 1.1
  const py = ys.length > 1 ? ys[1]! - ys[0]! : h + (px - w)
  const layout = (cols: number) => {
    const rows = Math.ceil(n / cols)
    const width = xs[0]! + (cols - 1) * px + w
    const height = ys[0]! + (rows - 1) * py + h
    const scale = Math.min(1, room.width / width, room.height / height)
    return { cols, scale }
  }
  const grid = layout(Math.max(1, xs.length))
  const row = ys.length === 1 ? layout(n) : grid
  const { cols, scale } = row.scale >= grid.scale ? row : grid
  const places = Array.from({ length: n }, (_, i) => ({
    x: (xs[0]! + (i % cols) * px) * scale,
    y: (ys[0]! + Math.floor(i / cols) * py) * scale,
  }))
  return { places, scale }
}

function fillCollection(slot: Slot, item: ContentCollection, ctx: Context) {
  const group = slot.el as GroupElement
  const tpl = slot.items!
  // samples between the user's cards hold their places while there are cards enough
  const items =
    ctx.samples && item.items.length <= tpl.length
      ? item.items
      : item.items.filter((parts) => parts.some(isOwn))
  const n = ctx.samples ? Math.max(tpl.length, items.length) : items.length
  // the room on the page right of and below the collection's start, as wide as its margin
  const room = {
    width: ctx.page.width - 2 * Math.max(0, slot.box.x),
    height: ctx.page.height * 0.96 - slot.box.y,
  }
  const { places, scale } = gridPlaces(tpl, n, room)
  const made = places.map((at, i) => {
    const card = { id: '', background: '', elements: [tpl[i] ?? tpl[0]!] }
    const copy = clonePageWithNewIds(card).elements[0] as GroupElement
    if (scale < 1) {
      scaleInternals(copy, scale)
      copy.width *= scale
      copy.height *= scale
    }
    return Object.assign(copy, at)
  })
  const first = Math.min(...tpl.map((t) => group.children.indexOf(t)))
  for (const card of tpl) remove(group.children, card)
  group.children.splice(first, 0, ...made)
  const page = { x: 0, y: 0, ...ctx.page }
  made.forEach((g, i) => {
    const slots = itemSlots(g, { x: slot.box.x, y: slot.box.y }, 'template', page)
    if (items[i]) fillLevel(slots, items[i].filter(isOwn), g.children, g.height, ctx)
  })
  // the group's box holds its items
  group.width = Math.max(...group.children.map((c) => c.x + c.width))
  group.height = Math.max(...group.children.map((c) => c.y + c.height))
}

// ───────────────────────────── a page

/**
 * Fill one level (a page or a collection item): content into slots, unused slots out,
 * the filled text fitted in its room. `list` and `limit` are the level's elements and
 * its bottom, in its own coordinates.
 */
function fillLevel(
  slots: Slot[],
  items: ContentItem[],
  list: CanvasElement[],
  limit: number,
  ctx: Context,
  room?: (slot: Slot) => number,
) {
  let { pairs, rest } = assign(items, slots, room, ctx.keep)
  // samples hold their places, but never one the user's content needs
  if (rest.some(isOwn) && !items.every(isOwn))
    ({ pairs, rest } = assign(items.filter(isOwn), slots, room, ctx.keep))
  pairs = pairs.filter(([item]) => isOwn(item))
  ctx.report.rest.push(...rest.filter(isOwn))
  ctx.report.filled += pairs.length
  const texts: { el: TextElement; list: CanvasElement[] }[] = []
  for (const [item, slot] of pairs) {
    if (item.el && item.kind !== 'collection') {
      ctx.ids.set(slot.el.id, item.el.id)
      slot.el.id = item.el.id
      if (ctx.keep) Object.assign(slot.el, { role: item.role, name: item.el.name ?? slot.el.name })
    }
    if (item.kind === 'text' && slot.el.type === 'text') {
      fillText(slot.el, item, ctx.source)
      // a button's text that brought no target keeps the template's page link for now: the
      // caller checks it still fits the page it goes to
      if (item.role === 'cta' && !item.link && slot.el.link && 'page' in slot.el.link)
        ctx.report.buttons.push(slot.el)
      ctx.filled.set(slot.el, item)
      takeMotion(slot.el, item.motion)
      texts.push({ el: slot.el, list: slot.list })
    } else if (item.kind === 'picture' && slot.el.type === 'image') fillPicture(slot.el, item)
    else if (item.kind === 'object') fillObject(slot, item.el)
    else if (item.kind === 'collection') {
      fillCollection(slot, item, ctx)
      takeMotion(slot.el, item.motion)
    }
  }
  const used = new Set(pairs.map(([, s]) => s))
  const nobody = ctx.samples ? [] : portraitsOfNobody(slots, used)
  for (const slot of nobody) {
    used.add(slot)
    remove(slot.list, slot.el)
  }
  for (const slot of slots) {
    if (used.has(slot) || ctx.samples) continue
    if (dropsWhenUnused(slot)) {
      // the words beside a collection's cards may hold the user's
      const { items, el } = slot
      if (items && el.type === 'group') for (const card of items) remove(el.children, card)
      else remove(slot.list, el)
      if (slot.el.type === 'text') {
        // its copies go with it, before its backing is looked for
        for (const f of ctx.copies.get(slot.el) ?? []) remove(f.list, f.copy)
        ctx.copies.delete(slot.el)
        if (ctx.backings) removeBacking(slot.list, slot.el)
      }
    } else if (slot.el.type === 'text' && slot.el.placeholder) {
      // an unused layout placeholder stays, empty, and shows its prompt
      delete slot.el.paragraphs
      slot.el.text = ''
    }
  }
  for (const slot of nobody) removeFrameShapes(slot.list, elementAabb(slot.el))
  const full = { x: 0, y: 0, ...ctx.page }
  for (const t of texts) {
    // inside a group, the group's own elements bound the text
    const floor = t.list === list ? limit : Math.max(...t.list.map((c) => c.y + c.height))
    fitText(t.el, roomFor(t.el, t.list, floor, full), ctx, t.list)
  }
}

/**
 * The room a text slot of a page has when it is filled (as `fillLevel` measures it),
 * not counting the `ignore`d elements (slots that go when they stay unused).
 */
function slotRoom(
  slot: Slot,
  page: Page,
  size: { width: number; height: number },
  ignore?: Set<CanvasElement>,
): number {
  if (slot.el.type !== 'text') return 0
  const height = page.height ?? size.height
  const floor =
    slot.list === page.elements
      ? height - height * 0.04
      : Math.max(...slot.list.map((c) => c.y + c.height))
  return roomFor(slot.el, slot.list, floor, { x: 0, y: 0, width: size.width, height }, ignore)
}

/** each text slot's room on the page, the slots that go when unused leaving theirs */
export function slotRooms(
  slots: Slot[],
  page: Page,
  size: { width: number; height: number },
): (slot: Slot) => number {
  const loose = new Set(
    slots.filter((s) => s.el.type === 'text' && dropsWhenUnused(s)).map((s) => s.el),
  )
  const rooms = new Map(slots.map((s) => [s, slotRoom(s, page, size, loose)]))
  return (slot) => rooms.get(slot) ?? 0
}

// ───────────────────────────── text copies

/** each original's copies, with the list each copy sits in and its offset from the original */
function followers(
  page: Page,
  copies: Map<TextElement, TextElement> | undefined,
): Map<TextElement, Follower[]> {
  const out = new Map<TextElement, Follower[]>()
  if (!copies?.size) return out
  const walk = (list: CanvasElement[]) => {
    for (const el of list) {
      if (el.type === 'group') walk(el.children)
      const original = el.type === 'text' ? copies.get(el) : undefined
      if (!original || el.type !== 'text') continue
      const f = {
        copy: el,
        list,
        dx: el.x - original.x,
        dy: el.y - original.y,
        dh: el.height - original.height,
      }
      out.set(original, [...(out.get(original) ?? []), f])
    }
  }
  walk(page.elements)
  return out
}

/**
 * A copy follows its filled original: the same words in its own style, its offset from
 * the original, and the original's change of height and fit.
 */
function follow(original: TextElement, f: Follower, ctx: Context) {
  const { copy } = f
  const item = ctx.filled.get(original)
  if (item) {
    fillText(copy, { ...item, el: undefined })
    // the design's, not a second text of the user's
    copy.id = sampleId(copy)
  } else if (original.placeholder && !original.text) {
    // an unused layout placeholder is emptied, and so is its copy
    delete copy.paragraphs
    copy.text = ''
  } else return
  copy.x = original.x + f.dx
  copy.y = original.y + f.dy
  copy.height = Math.max(1, original.height + f.dh)
  for (const key of ['autoHeight', 'autofit', 'fontScale', 'lnSpcReduction'] as const) {
    if (original[key] === undefined) delete copy[key]
    else Object.assign(copy, { [key]: original[key] })
  }
  if (ctx.report.fit.includes(original.id)) ctx.report.fit.push(copy.id)
}

/** Fill a template page (a fresh copy, in place) with a page's content. */
export function fillPage(
  page: Page,
  { slots, copies }: PageRoles,
  items: ContentItem[],
  size: { width: number; height: number },
  how: Pick<Context, 'measurer' | 'backings' | 'keep' | 'samples'>,
): FillReport {
  const report: FillReport = { rest: [], filled: 0, fit: [], empty: [], buttons: [] }
  const sections = sectionTexts(page.elements)
  const height = page.height ?? size.height
  const ctx: Context = {
    ...how,
    page: { width: size.width, height },
    source: page,
    report,
    copies: followers(page, copies),
    filled: new Map(),
    ids: new Map(),
  }
  const held = contentGroups(page.elements)
  fillLevel(slots, items, page.elements, height - height * 0.04, ctx, slotRooms(slots, page, size))
  for (const [original, fs] of ctx.copies) for (const f of fs) follow(original, f, ctx)
  // a group whose slots all went goes too (a group needs children), and so does one left
  // with only its decoration
  pruneEmptyGroups(page.elements, held)
  report.empty = emptySections(page.elements, sections)
  // what the template said of a slot goes for the element now in it
  remapSync(page.elements, ctx.ids)
  remapCtaBar(page, ctx.ids)
  return report
}
