// SPDX-License-Identifier: Apache-2.0
// Roles at apply time (docs/spec/template-semantics.md, Keeping content): an element's or
// a page's own role wins, a Slides placeholder has its placeholder's role, and a page
// without roles has a minimal set inferred from its geometry and text. This module is the
// one to replace once every template carries its own roles.
import type { ElementRole, PageRole } from '../roles'
import type { CanvasElement, GroupElement, Page, PlaceholderRole, TextElement } from '../types'
import { createGroup } from '../utils/factory'
import { elementAabb, rectsIntersect, unionRects } from '../utils/geometry'
import { placedElements } from '../utils/placed'
import { isSample } from '../utils/sample'
import { holdsContent } from '../utils/take-template'
import { textCopies } from './copies'
import { isGround } from './rest'

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** an element with a role, and where it sits on the page */
export interface Slot {
  el: CanvasElement
  role: ElementRole
  /** page px (a group child's box offset by its groups) */
  box: Box
  /** the list the element sits in: the page's elements or its group's children */
  list: CanvasElement[]
  /** a collection: its items (groups) */
  items?: GroupElement[]
  /** the box of the item group (a card) it sits in, outside a collection */
  card?: Box
}

export interface PageRoles {
  role?: PageRole
  /** the page role is the page's own, not inferred */
  ownRole: boolean
  /** in reading order */
  slots: Slot[]
  /** what of the user's travels as it is (rest.ts), in paint order at page coordinates */
  things: CanvasElement[]
  /** the page's text copies (shadows, outlines), each to its original; never slots */
  copies: Map<TextElement, TextElement>
}

/** the deck being redesigned, or the template that redesigns it */
export type Side = 'source' | 'template'

const PLACEHOLDER_ROLE: Record<PlaceholderRole, ElementRole> = {
  title: 'title',
  subtitle: 'subtitle',
  body: 'body',
  body2: 'body',
  heading: 'heading',
  heading2: 'heading',
}

/** the built-in layouts' page roles (layouts/layouts.ts) */
const LAYOUT_ROLE: Record<string, PageRole> = {
  'title-slide': 'title',
  'title-content': 'content',
  'section-header': 'section',
  'two-content': 'two-content',
  comparison: 'comparison',
}

const bottom = (b: Box) => b.y + b.height
const right = (b: Box) => b.x + b.width
const overlapX = (a: Box, b: Box) => Math.min(right(a), right(b)) - Math.max(a.x, b.x)

/** top to bottom, then left to right (boxes that share a line read left to right) */
function readingOrder(a: Box, b: Box): number {
  const line = Math.min(a.height, b.height) * 0.5
  return Math.abs(a.y - b.y) < line ? a.x - b.x : a.y - b.y
}
/**
 * Slots in reading order, the slots of one item group together in its place: entries
 * written in rows (every heading, then every body) fill the cards entry by entry even
 * where one card's heading sits a little higher than the next card's.
 */
export function slotOrder(a: { box: Box; item?: Box }, b: { box: Box; item?: Box }): number {
  if (a.item && b.item && a.item !== b.item)
    return readingOrder(a.item, b.item) || readingOrder(a.box, b.box)
  return readingOrder(a.box, b.box)
}

/**
 * An element order that goes back up a column is not a reading path: section headings
 * written before their items, pictures stacked in paint order.
 */
function stepsBack(boxes: Box[]): boolean {
  return boxes.some((b, i) => {
    const a = boxes[i - 1]
    return !!a && bottom(b) <= a.y && overlapX(a, b) > Math.min(a.width, b.width) / 2
  })
}

/** the widest gap first: it beat rows-first cuts on the labelled pages */
export function xyCut<T>(list: T[], boxOf: (t: T) => Box): T[] {
  if (list.length < 2) return list
  const widest = (lo: (b: Box) => number, hi: (b: Box) => number) => {
    let end = -Infinity
    let best: { at: number; size: number } | undefined
    for (const b of list.map(boxOf).sort((p, q) => lo(p) - lo(q))) {
      if (end > -Infinity && lo(b) - end > (best?.size ?? 0))
        best = { at: lo(b), size: lo(b) - end }
      end = Math.max(end, hi(b))
    }
    return best
  }
  const y = widest((b) => b.y, bottom)
  const x = widest((b) => b.x, right)
  const [start, cut] = y && (!x || y.size >= x.size) ? [(b: Box) => b.y, y] : [(b: Box) => b.x, x]
  if (!cut) return [...list].sort((p, q) => readingOrder(boxOf(p), boxOf(q)))
  const first = list.filter((t) => start(boxOf(t)) < cut.at)
  const rest = list.filter((t) => !first.includes(t))
  return [...xyCut(first, boxOf), ...xyCut(rest, boxOf)]
}

/**
 * The slots of each role in reading order (docs/spec/ai.md, Writing it out, Reading
 * order), each role keeping its places among the others. A template's role keeps its
 * element order unless that steps back up a column; the user's own page (no element
 * order given) is read by the gaps between its boxes, so that bringing a box to front
 * does not move its text.
 */
function readingQueues<T extends { el: CanvasElement; role: ElementRole; box: Box; item?: Box }>(
  slots: T[],
  inElementOrder?: T[],
): T[] {
  const queues = new Map<ElementRole, T[]>()
  for (const s of inElementOrder ?? slots) queues.set(s.role, [...(queues.get(s.role) ?? []), s])
  const boxOf = (s: T) => s.item ?? s.box
  for (const [role, list] of queues)
    if (!inElementOrder || stepsBack(list.map(boxOf))) queues.set(role, xyCut(list, boxOf))
  // a card holding more than one number text (a step number and a count) is ambiguous
  const numbered = new Map<Box, number>()
  for (const s of slots)
    if (s.item && numberIn(s.el) !== undefined)
      numbered.set(s.item, (numbered.get(s.item) ?? 0) + 1)
  // each numbered set of cards on its own: a role's slots in those cards take the
  // role's places they hold, in the cards' order
  const sets = [...queues.values()].map((l) => cardNumbers(l, numbered))
  for (const numbers of sets)
    for (const list of numbers ? queues.values() : []) {
      const at = (s: T) => (s.item ? numbers!.get(s.item) : undefined)
      const carded = list.filter((s) => at(s) !== undefined).sort((a, b) => at(a)! - at(b)!)
      list.forEach((s, i) => {
        if (at(s) !== undefined) list[i] = carded.shift()!
      })
    }
  return slots.map((s) => queues.get(s.role)!.shift()!)
}

const numberIn = (el: CanvasElement) =>
  el.type === 'text' ? /^\s*(\d{1,2})\.?\s*$/.exec(el.text)?.[1] : undefined

/**
 * Cards numbered 1…n, one number text in each, are read in their numbers' order
 * whatever the geometry (a U-shaped route of steps); numbers outside cards (counts)
 * and cards that already read n…1 keep the geometric rule.
 */
function cardNumbers(
  list: { el: CanvasElement; item?: Box }[],
  numbered: Map<Box, number>,
): Map<Box, number> | undefined {
  const out = new Map<Box, number>()
  for (const s of list) {
    const n = numberIn(s.el)
    if (n === undefined || !s.item || numbered.get(s.item) !== 1) return undefined
    out.set(s.item, Number(n))
  }
  const read = [...out.values()]
  const sorted = [...read].sort((a, b) => a - b)
  // a countdown already read n…1 (the 3-2-1 backup rule) stays as it is
  const countdown = read.every((v, i) => v === read.length - i)
  return out.size > 1 && !countdown && sorted.every((v, i) => v === i + 1) ? out : undefined
}

/**
 * A group without a role on a template page that repeats beside its siblings (a menu's
 * name-and-price rows, a process's steps) is a card: its slots read as one entry.
 */
function repeatsBeside(g: GroupElement, siblings: CanvasElement[]): boolean {
  const sig = (k: GroupElement) =>
    k.children
      .map((c) => `${c.type}:${c.role ?? ''}`)
      .sort()
      .join()
  if (
    !g.children.some((c) => c.type === 'text' && c.role) ||
    g.children.some((c) => c.role === 'title')
  )
    return false
  const mine = sig(g)
  return siblings.filter((s) => s.type === 'group' && !s.role && sig(s) === mine).length >= 2
}

/** any element in the list (or its groups) has a role of its own */
function hasOwnRoles(els: CanvasElement[]): boolean {
  return els.some((e) => !!e.role || (e.type === 'group' && hasOwnRoles(e.children)))
}

/** holds something of the user's, be it a link on the template's group */
export const holdsOwn = (el: CanvasElement): boolean =>
  (el.type === 'group' && el.children.some(holdsOwn)) ||
  ((el.type === 'group' ? !!el.link : holdsContent([el])) && !isSample(el))

/** the user's link on a group goes to all its content without one, else to the first it may take;
 * its name to its drawing, else to the first in it without one (`regroup`: to several drawings) */
function handedDown(el: CanvasElement): CanvasElement {
  if (el.type !== 'group' || isThing(el)) return el
  const group = { ...el, children: el.children.map(handedDown) }
  if ((!el.link && !el.name) || isSample(el)) return group
  const { link, ...own } = JSON.parse(JSON.stringify(group)) as GroupElement
  const parts = placedElements(own.children)
    .map((p) => p.el)
    .filter((c) => c.type !== 'group' && (c.role || !isSample(c)))
  const drawings = parts.filter(isThing)
  const heir = drawings.length < 2 && [...drawings, ...parts].find((c) => !c.name)
  if (heir && own.name) heir.name = own.name
  if (!link) return own
  const words = parts.filter((c) => !/^(shape|line|form)$/.test(c.type))
  const holds = words.length ? words : parts
  const free = holds.filter((c) => !c.link)
  if (!free.length) free.push(...holds.filter((c) => isSample(c) || 'page' in c.link!).slice(0, 1))
  for (const c of free) c.link = link
  return own
}

/** the user's, and no content for a slot: a shape, a line, a drawing or a group of their own */
function isThing(el: CanvasElement): boolean {
  if (!holdsOwn(el)) return false
  if (el.hidden) return true
  if (el.type === 'text') return el.role === 'blank' || !!el.field || !!el.calc
  if (el.type === 'image') return !el.role && !!(el.generated || el.equation || el.zoom)
  if (el.type === 'media') return el.kind === 'audio'
  if (el.type !== 'group') return el.type !== 'table' && el.type !== 'chart'
  if (/^(chart|table|picture|icon|logo)$/.test(el.role ?? '')) return true
  if (el.role === 'collection' && el.children.some(holdsThing)) return true
  const moves = el.custom?.some((k) => k.startsWith('animation'))
  return !isSample(el) && (!!el.rotation || el.opacity < 1 || !!moves || !hasOwnRoles([el]))
}

const holdsThing = (el: CanvasElement): boolean =>
  isThing(el) || (el.type === 'group' && el.children.some(holdsThing))

/** groups of the same size and kinds of children: the repeated items of a collection */
function repeatedGroups(g: GroupElement): GroupElement[] | null {
  const kids = g.children.filter((c): c is GroupElement => c.type === 'group')
  if (kids.length < 2 || kids.length < g.children.length * 0.5) return null
  const sig = (k: GroupElement) =>
    k.children
      .map((c) => c.type)
      .sort()
      .join()
  const [first] = kids
  const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(a, b) * 0.15
  const like = kids.filter(
    (k) => sig(k) === sig(first!) && near(k.width, first!.width) && near(k.height, first!.height),
  )
  return like.length >= 2 && like.length === kids.length ? kids : null
}

/** text that reads on its own: not a field (slide number, date) and not empty */
const hasText = (el: TextElement) => !el.field && el.text.trim().length > 0
const LETTER = /\p{L}/u

/** The drawings of a group of the user's with a name, whose words go to the template, as that
 * group: `found` is what the group holds. */
function regroup(el: GroupElement, found: Found[], at: Omit<Found, 'el'>, page: Box): Found[] {
  const drawn = found.filter((f) => f.thing && !f.el.hidden && !isGround(f.el, page))
  if (!el.name || el.role || isSample(el) || drawn.length < 2) return found
  const box = unionRects(drawn.map((f) => f.box))
  const children = drawn.map((f) => ({ ...f.el, x: f.box.x - box.x, y: f.box.y - box.y }))
  const group = createGroup({ id: el.id, name: el.name, ...box, children })
  return [...found.filter((f) => !drawn.includes(f)), { ...at, el: group, box, thing: true }]
}

interface Found {
  el: CanvasElement
  box: Box
  list: CanvasElement[]
  role?: ElementRole
  items?: GroupElement[]
  /** the box of the item group (role `item`) it sits in, outside a collection */
  item?: Box
  thing?: boolean
}

/**
 * The elements of a list that can carry content, with their roles where known (own,
 * placeholder, media). Text with no known role is left for `textRoles`.
 */
function find(
  els: CanvasElement[],
  origin: { x: number; y: number },
  side: Side,
  own: boolean,
  page: Box,
  out: Found[],
  copies?: ReadonlyMap<CanvasElement, unknown>,
  item?: Box,
) {
  for (const el of els) {
    // slide-master shapes are the deck's old design; a text's copy follows the text;
    // the Header and Footer boxes (date, footer text, number) are furniture, not content
    if (el.master || copies?.has(el) || (el.type === 'text' && el.footer)) continue
    const box = { x: origin.x + el.x, y: origin.y + el.y, width: el.width, height: el.height }
    const at = { el, box, list: els, ...(item ? { item } : {}) }
    const thing = side === 'source' && isThing(el)
    if (thing) out.push({ ...at, thing })
    if (thing || el.hidden) continue
    const collection = (g: GroupElement, items: GroupElement[]) => {
      out.push({ ...at, role: 'collection', items })
      // what lies beside its cards reads on its own; the cards are passed over, as copies are
      const passed = new Map([...(copies ?? []), ...items.map((i) => [i, g] as const)])
      find(g.children, box, side, own, page, out, passed, item)
    }
    // the user's own box among the roles is content by what it is
    const mine = side === 'source' && !el.role && el.type !== 'group' && !isSample(el)
    if (own && !mine) {
      const role =
        el.role ??
        (el.type === 'text' && el.placeholder ? PLACEHOLDER_ROLE[el.placeholder] : undefined)
      // a write-in line is the form's design: it stays, and is never carried
      if (role === 'blank') continue
      const items =
        role === 'collection' && el.type === 'group'
          ? el.children.filter((c): c is GroupElement => c.type === 'group' && c.role === 'item')
          : []
      // the words in the user's own menu or button are content, their group is not
      const whole = side === 'template' || el.type !== 'group'
      if (items.length) collection(el as GroupElement, items)
      else if (role && role !== 'section' && role !== 'item' && whole) out.push({ ...at, role })
      // a page band or a decorative group may hold elements with roles; an item group's
      // slots read as one entry (a card's heading, price and body together)
      else if (el.type === 'group') {
        const card =
          role === 'item' || (side === 'template' && !role && !item && repeatsBeside(el, els))
        const held: Found[] = []
        find(el.children, box, side, own, page, held, copies, card ? box : item)
        out.push(...(side === 'source' ? regroup(el, held, at, page) : held))
      }
      // a sample text without a role (not a number or a sign: decoration)
      else if (side === 'source' && el.type === 'text' && hasText(el) && LETTER.test(el.text))
        out.push(at)
      continue
    }
    switch (el.type) {
      case 'text':
        if (el.placeholder && (side === 'template' || hasText(el)))
          out.push({ ...at, role: PLACEHOLDER_ROLE[el.placeholder] })
        else if (hasText(el)) out.push(at)
        break
      case 'image': {
        const object = !!(el.generated || el.equation || el.zoom)
        if (side === 'source') {
          // an icon, QR code, equation or zoom stays as it is: `object` content
          if (el.generated?.kind === 'qr') out.push({ ...at, role: 'qr' })
          else if (object) out.push({ ...at, role: 'icon' })
          else if (el.src) out.push({ ...at, role: 'picture' })
        } else {
          // small pictures (logos, marks) and generated ones are the template's design
          const small = el.width * el.height < page.width * page.height * 0.015
          if (!object && !(small && el.src)) out.push({ ...at, role: 'picture' })
        }
        break
      }
      case 'table':
        out.push({ ...at, role: 'table' })
        break
      case 'chart':
        out.push({ ...at, role: 'chart' })
        break
      case 'media':
        out.push({ ...at, role: 'video' })
        break
      case 'group': {
        const items = repeatedGroups(el)
        if (items) collection(el, items)
        else find(el.children, box, side, own, page, out, copies)
        break
      }
    }
  }
}

/**
 * Roles for the text no role was known for: the largest text in the upper two thirds is
 * the title (unless a placeholder is), the text right below it the subtitle, a list or
 * long text body, other text a label.
 */
function textRoles(found: Found[], area: Box, subtitle: boolean) {
  const open = found.filter(
    (f): f is Found & { el: TextElement } => !f.role && f.el.type === 'text',
  )
  if (!open.length) return
  const size = (f: { el: TextElement }) => f.el.fontSize
  let title = found.find((f) => f.role === 'title')
  if (!title) {
    const upper = open.filter((f) => f.box.y < area.y + (area.height * 2) / 3)
    const pick = (upper.length ? upper : open).reduce((a, b) =>
      size(b) > size(a) || (size(b) === size(a) && b.box.y < a.box.y) ? b : a,
    )
    pick.role = 'title'
    title = pick
  }
  if (subtitle && !found.some((f) => f.role === 'subtitle') && title.el.type === 'text') {
    const t = title as Found & { el: TextElement }
    const below = open
      .filter(
        (f) =>
          !f.role &&
          size(f) < size(t) &&
          overlapX(f.box, t.box) > 0 &&
          f.box.y >= bottom(t.box) - t.box.height * 0.25 &&
          f.box.y - bottom(t.box) <= area.height * 0.2,
      )
      .sort((a, b) => a.box.y - b.box.y)[0]
    if (below) below.role = 'subtitle'
  }
  otherRoles(open)
}

/** a list or long text is body, other text a label */
function otherRoles(found: (Found & { el: TextElement })[]) {
  for (const f of found) {
    if (f.role) continue
    const text = f.el.text.trim()
    const list = f.el.listStyle && f.el.listStyle !== 'none'
    f.role = list ? 'list' : text.length >= 60 || text.includes('\n') ? 'body' : 'label'
  }
}

/** the slots of one level (a page, or a collection item) in reading order, and its things */
function slotsOf(
  els: CanvasElement[],
  origin: Box,
  side: Side,
  page: Box,
  top: boolean,
  copies?: ReadonlyMap<CanvasElement, unknown>,
): Pick<PageRoles, 'slots' | 'things'> {
  const own = hasOwnRoles(els)
  const found: Found[] = []
  find(els, origin, side, own, page, found, copies)
  // the user's words and pictures that lie on their drawing are part of it; a shape across
  // the page is its ground or a band, on which they are content
  const placed = (f: Found) => elementAabb({ ...f.el, x: f.box.x, y: f.box.y })
  const drawn = found
    .filter((f) => f.thing && !f.el.hidden)
    .map(placed)
    .filter((b) => b.width < page.width * 0.85 && b.height < page.height * 0.85)
  for (const f of found)
    if (!f.el.role && !(f.el.type === 'text' && f.el.placeholder) && !isSample(f.el))
      f.thing ||= drawn.some((b) => rectsIntersect(b, placed(f)))
  const open = found.filter((f) => !f.thing)
  // text without a role: all of it on a page without roles, the user's own on one with them
  textRoles(open, top ? page : origin, top)
  const roled = open.filter((f): f is Found & { role: ElementRole } => !!f.role)
  const inOrder = side === 'template' ? roled : undefined
  return {
    things: found.flatMap((f) => (f.thing ? [{ ...f.el, x: f.box.x, y: f.box.y }] : [])),
    slots: readingQueues([...roled].sort(slotOrder), inOrder).map(
      ({ el, role, box, list, items, item }) => ({
        el,
        role,
        box,
        list,
        ...(items ? { items } : {}),
        ...(item ? { card: item } : {}),
      }),
    ),
  }
}

/** the slots of a collection item (group child coordinates, offset to the page) */
export function itemSlots(
  item: GroupElement,
  origin: { x: number; y: number },
  side: Side,
  page: Box,
  copies?: ReadonlyMap<CanvasElement, unknown>,
) {
  const box = { x: origin.x + item.x, y: origin.y + item.y, width: item.width, height: item.height }
  return slotsOf(item.children, box, side, page, false, copies).slots
}

const TEXT_SLOT = (s: Slot) => s.el.type === 'text'

/** a page role from what the page holds, when the page has none of its own */
function inferPageRole(
  page: Page,
  slots: Slot[],
  index: number,
  count: number,
): PageRole | undefined {
  const fromLayout = page.layout ? LAYOUT_ROLE[page.layout] : undefined
  if (fromLayout) return fromLayout
  const n = (...roles: ElementRole[]) => slots.filter((s) => roles.includes(s.role)).length
  if (n('quote')) return 'quote'
  const bodies = slots.filter((s) => ['body', 'list', 'table', 'chart'].includes(s.role))
  // two bodies side by side
  const [a, b] = bodies
  const sideBySide =
    bodies.length === 2 && overlapX(a!.box, b!.box) <= 0 && Math.abs(a!.box.y - b!.box.y) < 80
  if (sideBySide) return n('heading') >= 2 ? 'comparison' : 'two-content'
  if (bodies.length) return 'content'
  const texts = slots.filter((s) => TEXT_SLOT(s) && s.role !== 'label').length
  if (n('picture') && texts <= 2) return 'picture'
  if (!n('title')) return undefined
  if (index === 0) return 'title'
  return index === count - 1 && count > 1 ? 'closing' : 'section'
}

/** What a page holds, by role, and what it is for. */
export function pageRoles(
  page: Page,
  size: { width: number; height: number },
  side: Side,
  index: number,
  count: number,
): PageRoles {
  const area = { x: 0, y: 0, width: size.width, height: page.height ?? size.height }
  const elements = side === 'source' ? page.elements.map(handedDown) : page.elements
  const copies = textCopies({ ...page, elements }, size)
  const { slots, things } = slotsOf(elements, area, side, area, true, copies)
  if (page.role) return { role: page.role, ownRole: true, slots, things, copies }
  // a template's first page is its cover
  const role =
    side === 'template' && index === 0 ? 'title' : inferPageRole(page, slots, index, count)
  return { role, ownRole: false, slots, things, copies }
}
