// SPDX-License-Identifier: Apache-2.0
/**
 * What the pages of a design already use (docs/spec/agent-editors.md, What the pages use): each
 * page's layout, look and motion in a few words, so that the next page differs. Pure: an open
 * design and the page specs of a staged deck (packages/cli/src/mcp/deck.ts) both read it.
 */
import type { ArtboardDocument, CanvasElement, Fill } from '../types'
import { pageHeight } from '../utils/pages'
import { area, fillColor, flatten, parse, relLum } from './critic-base'
import type { Box, Rgb } from './critic-types'
import { hueFamily } from './style-never'

export interface LedgerItem {
  kind: 'text' | 'picture' | 'chart' | 'table' | 'shape'
  box: Box
  /** a text's font size, font and alignment */
  size?: number
  font?: string
  align?: string
  /** a shape's solid fill, or `gradient` */
  fill?: string
}

export interface LedgerPage {
  width: number
  height: number
  items: LedgerItem[]
  /** a colour, or `picture` or `gradient` */
  ground?: string
  motion?: string[]
}

export interface PagesUsed {
  /** one line a page: its number from 0, layout | look | motion */
  pages: string[]
  /** runs of neighbours with one layout, as page numbers */
  repeats?: string[]
  note: string
}

/** pages listed: a new page is compared with those near it */
const LISTED = 20
const NOTE =
  'Before you add or redo a page: give it a layout its neighbours do not have, inside the same look.'

/** the ninth of the page a box's middle stands in; a box over most of an axis has no side on it */
function place([x, y, w, h]: Box, page: LedgerPage, align?: string): string {
  const side = (at: number, share: number, names: [string, string, string]) =>
    share >= 0.8 ? '' : names[at < 0.4 ? 0 : at > 0.6 ? 2 : 1]
  const across =
    w >= 0.8 * page.width && align
      ? align === 'center'
        ? 'centre'
        : align === 'right'
          ? 'right'
          : 'left'
      : side((x + w / 2) / page.width, w / page.width, ['left', 'centre', 'right'])
  const down = side((y + h / 2) / page.height, h / page.height, ['top', 'middle', 'bottom'])
  return [down, across].filter(Boolean).join(' ') || 'full'
}

/** three or more boxes of one kind and size: a row, a column or a grid of them */
function repeated(page: LedgerPage): { count: number; how: string } | undefined {
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.05 * Math.max(a, b)
  let best: LedgerItem[] = []
  for (const kind of ['shape', 'picture', 'text'] as const) {
    const items = page.items.filter(
      (it) => it.kind === kind && area(it.box) >= 0.01 * page.width * page.height,
    )
    for (const it of items) {
      const alike = items.filter(
        (o) =>
          near(o.box[2], it.box[2]) &&
          (kind === 'text' ? o.size === it.size : near(o.box[3], it.box[3])),
      )
      if (alike.length > best.length) best = alike
    }
    // the cards, not the texts on them
    if (best.length >= 3) break
  }
  if (best.length < 3) return undefined
  const lines = (axis: 0 | 1, room: number) =>
    new Set(best.map((it) => Math.round((it.box[axis] / room) * 20))).size
  const columns = lines(0, page.width)
  const rows = lines(1, page.height)
  return { count: best.length, how: rows === 1 ? 'row' : columns === 1 ? 'column' : 'grid' }
}

function layoutOf(page: LedgerPage): string {
  const texts = page.items.filter((it) => it.kind === 'text')
  const lead = texts.reduce<LedgerItem | undefined>(
    (top, it) => ((it.size ?? 0) > (top?.size ?? 0) ? it : top),
    undefined,
  )
  const group = repeated(page)
  const masses = page.items
    .filter(
      (it) =>
        (it.kind === 'chart' || it.kind === 'table' || (it.kind === 'picture' && !group)) &&
        area(it.box) >= 0.08 * page.width * page.height,
    )
    .map((it) => `${it.kind} ${place(it.box, page)}`)
  // with neither, the largest other text tells one page from the next
  const body =
    masses.length || group
      ? undefined
      : texts
          .filter((it) => it !== lead)
          .reduce<LedgerItem | undefined>(
            (top, it) => (top && area(top.box) >= area(it.box) ? top : it),
            undefined,
          )
  return (
    [
      lead && `title ${place(lead.box, page, lead.align)}`,
      ...new Set(masses),
      group && `${group.count} in a ${group.how}`,
      body && `text ${place(body.box, page, body.align)}`,
    ]
      .filter(Boolean)
      .join(', ') || 'empty'
  )
}

function groundOf(ground: string | undefined): string {
  const rgb: Rgb | undefined = parse(ground)?.rgb
  if (!rgb) return ground === 'picture' || ground === 'gradient' ? `${ground} ground` : 'light'
  const lum = relLum(rgb)
  const tone = lum < 0.12 ? 'dark' : lum > 0.6 ? 'light' : 'mid'
  return [tone, hueFamily(ground)].filter(Boolean).join(' ')
}

function lookOf(page: LedgerPage): string {
  const texts = page.items.filter((it) => it.kind === 'text' && it.font)
  const lead = texts.sort((a, b) => (b.size ?? 0) - (a.size ?? 0))[0]
  return [groundOf(page.ground), lead?.font].filter(Boolean).join(', ')
}

/** the page with what fills it as its ground */
function grounded(page: LedgerPage): LedgerPage {
  const whole = 0.95 * page.width * page.height
  const fills = (it: LedgerItem) =>
    area(it.box) >= whole && (it.kind === 'picture' || it.kind === 'shape')
  const top = page.items.filter((it) => fills(it) && (it.kind === 'picture' || it.fill)).at(-1)
  return {
    ...page,
    items: page.items.filter((it) => !fills(it)),
    ground: top ? (top.kind === 'picture' ? 'picture' : top.fill) : page.ground,
  }
}

/** What the pages use; undefined with fewer than two pages. */
export function pagesUsed(given: LedgerPage[]): PagesUsed | undefined {
  if (given.length < 2) return undefined
  const pages = given.map(grounded)
  const layouts = pages.map(layoutOf)
  const repeats: string[] = []
  for (let from = 0; from < layouts.length;) {
    let to = from
    while (layouts[to + 1] === layouts[from] && layouts[from] !== 'empty') to++
    if (to > from) repeats.push(`${from}-${to}`)
    from = to + 1
  }
  return {
    pages: pages
      .map(
        (page, i) =>
          `${i}: ${[layouts[i], lookOf(page), page.motion?.join(', ') || 'still'].join(' | ')}`,
      )
      .slice(-LISTED),
    ...(repeats.length ? { repeats } : {}),
    note: NOTE,
  }
}

const KINDS: Partial<Record<CanvasElement['type'], LedgerItem['kind']>> = {
  text: 'text',
  image: 'picture',
  chart: 'chart',
  table: 'table',
  shape: 'shape',
}

const groundFill = (fill: Fill) => (typeof fill === 'string' ? fill : 'gradient')

/** Every page of a design too large to read at once, in a line each, and what they use. */
export function designIndex(doc: ArtboardDocument) {
  const used = designUsed(doc)
  return {
    ...(used ? { used } : {}),
    pageIndex: doc.pages.map((p, i) => ({
      index: i,
      ...(p.name ? { name: p.name } : {}),
      ...(p.role ? { role: p.role } : {}),
      elements: p.elements.length,
    })),
  }
}

/** The same of a design; a website's and an app's pages share their layout on purpose. */
export function designUsed(doc: ArtboardDocument): PagesUsed | undefined {
  if (doc.kind === 'site' || doc.kind === 'app' || doc.pages.length < 2) return undefined
  return pagesUsed(
    doc.pages.map((page): LedgerPage => {
      const items: LedgerItem[] = []
      const motion = new Set<string>(page.transition ? [page.transition.effect] : [])
      for (const { el, box, opacity } of flatten(page)) {
        for (const step of el.animations ?? []) motion.add(step.effect)
        const kind = el.type === 'media' && el.kind === 'video' ? 'picture' : KINDS[el.type]
        if (!kind || (el.type === 'text' && !el.text.trim())) continue
        const solid = el.type === 'shape' && opacity * (fillColor(el.fill)?.a ?? 0) > 0.9
        items.push({
          kind,
          box,
          ...(el.type === 'text'
            ? { size: el.fontSize, font: el.fontFamily, align: el.align }
            : {}),
          ...(solid ? { fill: groundFill(el.fill) } : {}),
        })
      }
      const ground = page.backgroundImage?.src ? 'picture' : groundFill(page.background)
      const height = pageHeight(doc, page)
      return { width: doc.width, height, items, ground, motion: [...motion] }
    }),
  )
}
