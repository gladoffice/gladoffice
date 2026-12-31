// SPDX-License-Identifier: Apache-2.0
// What a slide says and shows, for a website made of a deck (deck-site.ts;
// docs/spec/conversions.md, 14): its texts by role, pictures, charts, tables and drawings,
// without its decoration.
import type { PageRole } from '../roles'
import type {
  ArtboardDocument,
  CanvasElement,
  Fill,
  GroupElement,
  ImageElement,
  Page,
  ShapeElement,
  TextElement,
} from '../types'
import { pageRoles, type Box } from '../keep/infer'
import { firstColour, parseColor } from '../utils/color'
import { createImage } from '../utils/factory'

/** what stands together: the texts, pictures and drawings, and the shapes behind them */
export interface Content {
  body: CanvasElement[]
  panels: ShapeElement[]
}

export interface Slide extends Content {
  page: Page
  role?: PageRole
  head: { eyebrow?: TextElement; title?: TextElement; subtitle?: TextElement }
  /** the groups of `body` that are one item each (a person, a step, a price), by id */
  items: Map<string, Content>
  picture?: ImageElement
  background: Fill
}

const right = (b: Box) => b.x + b.width
const bottom = (b: Box) => b.y + b.height
const inside = (outer: Box, b: Box) =>
  b.x >= outer.x - 6 &&
  b.y >= outer.y - 6 &&
  right(b) <= right(outer) + 6 &&
  bottom(b) <= bottom(outer) + 6
export const words = (text: string) => text.replace(/\s+/g, ' ').trim()
const visible = (fill: Fill) => (parseColor(firstColour(fill))?.a ?? 0) > 0.5

/** bars and other marks drawn as shapes */
const charted = (el: GroupElement): boolean =>
  el.children.some((c) =>
    c.type === 'group' ? charted(c) : c.type === 'shape' && c.role === 'chart',
  )

/** one of several alike: a card of a row, a step of a list */
const isItem = (el: GroupElement, among: CanvasElement[]) =>
  el.role === 'item' ||
  among.filter(
    (o) =>
      o.type === 'group' &&
      Math.abs(o.width - el.width) < el.width * 0.05 &&
      Math.abs(o.height - el.height) < el.height * 0.05,
  ).length > 1

/** a group that is one drawing: a diagram, a turned group, art of lines */
export function isDrawing(el: GroupElement): boolean {
  if (
    el.role === 'chart' ||
    charted(el) ||
    el.diagram ||
    el.honeycomb ||
    el.assetRig ||
    el.assetSwatches ||
    Math.abs(el.rotation) > 3
  )
    return true
  const lines = el.children.filter((c) => c.type === 'line' || c.deco === 'drawing').length
  return lines >= 2 && lines >= el.children.length / 3
}

const holds = (el: CanvasElement, type: string): boolean =>
  el.type === type || (el.type === 'group' && el.children.some((c) => holds(c, type)))

/** The slides to turn, as copies: the shown ones, or all when none is; `notes` keeps the notes. */
export function shownPages(deck: ArtboardDocument, notes: boolean): Page[] {
  const shown = deck.pages.filter((page) => !page.hidden)
  return structuredClone(shown.length ? shown : deck.pages).map((page) => {
    delete page.hidden
    const said = [page.notes, ...(page.timeline?.segments.map((s) => s.notes) ?? [])]
    delete page.notes
    for (const segment of page.timeline?.segments ?? []) delete segment.notes
    const all = said.filter(Boolean).join('\n\n')
    if (notes && all) page.notes = all
    return page
  })
}

/** where running headers, footers and page numbers stand */
const atEdge = (b: Box, height: number) => b.y < height * 0.1 || bottom(b) > height * 0.9

/** What one slide says and shows, without its decoration. */
export function readSlide(
  page: Page,
  size: { width: number; height: number },
  index: number,
  count: number,
  repeated: ReadonlySet<string>,
): Slide {
  const roles = pageRoles(page, size, 'template', index, count)
  const roleOf = new Map(roles.slots.map((s) => [s.el, s.role]))
  const slide: Slide = {
    page,
    ...(roles.role ? { role: roles.role } : {}),
    head: {},
    items: new Map(),
    body: [],
    panels: [],
    background: page.background,
  }
  const visit = (els: CanvasElement[], dx: number, dy: number, into: Content) => {
    for (const el of els) {
      if (el.hidden) continue
      const at = { ...el, x: dx + el.x, y: dy + el.y }
      const covers = at.width >= size.width * 0.9 && at.height >= size.height * 0.9
      if (el.type === 'shape') {
        if (covers) {
          if (!el.fillImage && visible(el.fill) && el.opacity > 0.9) {
            slide.background = el.fill
            delete slide.picture
          }
        } else if (!el.master && (visible(el.fill) || el.stroke))
          into.panels.push(at as ShapeElement)
        continue
      }
      if (el.type === 'group' && !isDrawing(el)) {
        const item: Content = { body: [], panels: [] }
        const own = into === slide && isItem(el, els)
        visit(el.children, at.x, at.y, own ? item : into)
        if (item.body.length > 1) {
          slide.items.set(el.id, item)
          slide.body.push(at)
        } else {
          into.body.push(...item.body)
          into.panels.push(...item.panels)
        }
        continue
      }
      if (el.master || el.deco) continue
      if (el.type === 'text') {
        const text = words(el.text)
        const role = el.role ?? roleOf.get(el)
        const edge = atEdge(at, size.height)
        if (
          el.footer ||
          el.field ||
          roles.copies.has(el) ||
          ['page-number', 'blank', 'nav'].includes(role ?? '') ||
          !/[\p{L}\p{N}]/u.test(text) ||
          (edge &&
            el.fontSize < size.height * 0.04 &&
            /^[^\p{L}\p{N}%]*\d{1,3}(\s*[/|–-]\s*\d{1,3})?[^\p{L}\p{N}%]*$/u.test(text)) ||
          (edge && role !== 'title' && repeated.has(text))
        )
          continue
        const part =
          role === 'title' || role === 'eyebrow' || role === 'subtitle' ? role : undefined
        // an entry of a list keeps its own heading
        if (part && !slide.head[part] && (into === slide || el.role === part))
          slide.head[part] = at as TextElement
        else into.body.push(role ? ({ ...at, role } as TextElement) : at)
      } else if (el.type === 'image') {
        if (!el.src) continue
        // a logo in the corner of every slide is furniture
        const logo =
          index > 0 &&
          at.width * at.height < size.width * size.height * 0.015 &&
          (bottom(at) < size.height * 0.15 || at.y > size.height * 0.88)
        if (logo) continue
        if (covers) slide.picture = at as ImageElement
        else into.body.push(at)
      } else if (el.type === 'group') {
        if (holds(el, 'text') || el.role || el.assetRig || el.assetSwatches) into.body.push(at)
      } else if (el.type !== 'line' && !(el.type === 'media' && el.kind === 'audio'))
        into.body.push(at)
    }
  }
  visit(page.elements, 0, 0, slide)
  // a tile is the paper of the slide, not its picture
  if (page.backgroundImage?.src && page.backgroundImage.mode !== 'tile' && !slide.picture)
    slide.picture = createImage({ src: page.backgroundImage.src, x: 0, y: 0, ...size })
  // a subtitle far from its title, or a second column's, is content
  const { title, subtitle } = slide.head
  if (
    title &&
    subtitle &&
    !(roles.role === 'title' || Math.abs(subtitle.y - bottom(title)) < size.height * 0.12)
  ) {
    slide.body.push(subtitle)
    delete slide.head.subtitle
  }
  if (title && !slide.head.eyebrow) {
    const over = slide.body.find(
      (el): el is TextElement =>
        el.type === 'text' &&
        words(el.text).length <= 60 &&
        el.fontSize < title.fontSize * 0.7 &&
        bottom(el) <= title.y + 10 &&
        title.y - bottom(el) < size.height * 0.12 &&
        el.x < right(title) &&
        right(el) > title.x,
    )
    if (over) {
      slide.head.eyebrow = over
      slide.body.splice(slide.body.indexOf(over), 1)
    }
  }
  inOneLine(slide)
  for (const content of [slide, ...slide.items.values()])
    content.panels = content.panels.filter((p) => isGround(p, content, size))
  return slide
}

const isGround = (p: Box, content: Content, size: { width: number; height: number }) =>
  p.width * p.height < size.width * size.height * 0.5 &&
  p.width > size.width * 0.08 &&
  p.height > size.height * 0.05 &&
  content.body.some((el) => el.type !== 'shape' && inside(p, el))

/** steps above and below their numbered line read from left to right: all go below it */
function inOneLine(slide: Slide) {
  const { body, items } = slide
  const middle = (b: Box) => b.x + b.width / 2
  const marks = body.filter((el) => el.type === 'text' && words(el.text).length <= 3)
  const line = marks
    .map((mark) => marks.filter((o) => Math.abs(o.y - mark.y) < 6))
    .find((row) => row.length >= 3)
    ?.sort((a, b) => a.x - b.x)
  if (!line) return
  const step = middle(line[1]!) - middle(line[0]!)
  const under = bottom(line[0]!)
  const steps = line.map((mark) =>
    body.filter(
      (el) =>
        !line.includes(el) &&
        el.width < step * 1.1 &&
        Math.abs(middle(el) - middle(mark)) < step / 3,
    ),
  )
  const above = steps.map((els) => els.every((el) => bottom(el) <= under))
  const below = steps.map((els) => els.every((el) => el.y >= line[0]!.y))
  if (!steps.every((els, i) => els.length && above[i] !== below[i])) return
  if (new Set(above).size < 2) return
  for (const els of steps) {
    const down = under + 10 - Math.min(...els.map((el) => el.y))
    for (const el of els) {
      const item = items.get(el.id)
      for (const part of [el, ...(item ? [...item.body, ...item.panels] : [])]) part.y += down
    }
  }
}

/** The texts most slides repeat: a running header or footer. */
export function repeatedTexts(pages: Page[], height: number): Set<string> {
  const seen = new Map<string, number>()
  for (const page of pages) {
    const own = new Set<string>()
    const visit = (els: CanvasElement[], dy: number) => {
      for (const el of els)
        if (el.type === 'group') visit(el.children, dy + el.y)
        else if (
          el.type === 'text' &&
          words(el.text).length <= 80 &&
          atEdge({ ...el, y: dy + el.y }, height)
        )
          own.add(words(el.text))
    }
    visit(page.elements, 0)
    for (const text of own) seen.set(text, (seen.get(text) ?? 0) + 1)
  }
  return new Set([...seen].filter(([, n]) => n >= 3 && n > pages.length * 0.4).map(([t]) => t))
}
