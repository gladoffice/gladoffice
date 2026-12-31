// SPDX-License-Identifier: Apache-2.0
// A table as an infographic (docs/spec/editors/design-objects.md, A table as an infographic):
// native charts, large figures, a timeline or cards in the page's own colours, by rules.
import { createDiagram } from '@gladoffice/diagram-core'
import { resolveKind } from '../export/html/kind'
import { estimateMeasurer, refitText } from '../keep/fit'
import { readable } from '../keep/rest'
import { smartArt, type SmartArtLayout } from '../smartart/smartart'
import { SHRINK_STEPS } from '../text/autofit'
import type { ArtboardDocument, CanvasElement, Page, TableElement, TextElement } from '../types'
import { contrastRatio, firstColour, mixColors } from '../utils/color'
import { createGroup, createShape, createText } from '../utils/factory'
import { clamp } from '../utils/geometry'
import { findContainer, pageHeight } from '../utils/pages'
import { designPalette, isNeutral } from '../utils/recolor'
import { themeOf } from '../utils/theme'
import { minimumSize } from './critic-base'
import { fitScriptFonts } from './script-fonts'
import { isTime, tableCharts } from './table-deck'

/** in the order they are offered; the first that suits a table is its default */
export const INFOGRAPHIC_LAYOUTS = ['chart', 'figures', 'timeline', 'cards'] as const
export type InfographicLayout = (typeof INFOGRAPHIC_LAYOUTS)[number]
export interface Infographic {
  layout: InfographicLayout
  /** in the table's place, larger where the table is small */
  element: CanvasElement
}

const MAX_CHARTS = 3
const MAX_ITEMS = 8
const MAX_STEPS = 6
const MAX_LINES = 5
/** a number as people write it: 45 %, €1.2M, 3x, +12 */
const FIGURE = /^[^\p{L}\d]{0,3}\d[\d.,’' ]*[^\d]{0,4}$/u
const CLOCK = /^\d{1,2}[:.]\d{2}(\s*[–-]\s*\d{1,2}[:.]\d{2})?(\s*[ap]\.?m\.?)?$/i

const filled = (cells: string[]) => cells.filter(Boolean)
const inTime = (cells: string[]) =>
  cells.length > 0 && (isTime(cells) || cells.every((c) => CLOCK.test(c)))
const isFigures = (cells: string[]) =>
  cells.length > 0 && cells.every((c) => FIGURE.test(c)) && !inTime(cells)

interface Cells {
  /** the columns' names; none when the first row is a row like the others */
  names?: string[]
  /** without the names */
  rows: string[][]
}

/** The first row holds names when the table says so or a column below it holds figures or times. */
function cellsOf(table: TableElement): Cells | null {
  // a label over several rows is each row's; a figure is its first row's alone
  const over: { text: string; end: number }[] = []
  const grid = table.rows
    .map((r, y) =>
      r.cells.map((c, x) => {
        if (c.merged) return over[x] && y < over[x].end ? over[x].text : ''
        const text = c.text.replace(/\s+/g, ' ').trim()
        over[x] = { text: isFigures([text]) ? '' : text, end: y + (c.rowSpan ?? 1) }
        return text
      }),
    )
    .filter((r, y) => r.some((text, x) => text && !table.rows[y]!.cells[x]!.merged))
  if (grid.length < 2) return null
  const used = grid[0]!.map((_, i) => i).filter((i) => grid.some((r) => r[i]))
  const [head, ...body] = grid.map((r) => used.map((i) => r[i] ?? ''))
  const says = !!(table.look?.header || table.firstRow)
  const named =
    says ||
    (!head!.some((c) => isFigures([c])) &&
      head!.some((name, i) => {
        const cells = filled(body.map((r) => r[i]!))
        return isFigures(cells) || (inTime(cells) && !inTime([name]))
      }))
  return named ? { names: head!, rows: body } : { rows: [head!, ...body] }
}

interface Look {
  accent: string
  ink: string
  ground: string
  font: string
  size: number
}

function lookOf(doc: ArtboardDocument, page: Page, table: TableElement): Look {
  const { colors } = themeOf(doc)
  const scheme = doc.colorScheme?.[doc.colorScheme.shown ?? 'light']
  const used = designPalette({ ...doc, pages: [page] }).filter((c) => !isNeutral(c))
  const inks = [table.color, colors.dk1, colors.lt1, '#1a1a1a', '#ffffff']
  return {
    accent: readable(page, table, [
      ...(scheme ? [scheme.primary, scheme.accent] : []),
      ...used,
      colors.accent1,
      ...inks,
    ]),
    ink: readable(page, table, inks),
    ground: firstColour(page.background),
    font: table.fontFamily,
    size: table.fontSize,
  }
}

type Size = { width: number; height: number }

function charts({ names, rows }: Cells, size: Size, look: Look): CanvasElement | null {
  const head = names ?? rows[0]!.map((_, i) => String(i + 1))
  const table = tableCharts([head, ...rows])
  if (!table || table.left || table.mixed || table.rows < 2) return null
  if (table.charts.length > MAX_CHARTS) return null
  if (table.charts.some(({ shown }) => shown < table.rows)) return null
  const gap = Math.round(size.width * 0.03)
  const width = Math.round((size.width + gap) / table.charts.length) - gap
  const all = table.charts.map(({ chart: el, name, unit }, i) => {
    Object.assign(el, { x: i * (width + gap), y: 0, width, height: size.height })
    const { chart } = el
    const wedges = chart.type === 'doughnut'
    const parts = wedges ? chart.categories.length : chart.series.length
    const shades = Array.from({ length: parts }, (_, k) =>
      mixColors(look.accent, look.ground, (k / parts) * 0.8),
    )
    if (wedges) chart.series[0]!.pointColors = shades
    else chart.series.forEach((s, k) => (s.color = shades[k]!))
    if (chart.series.length === 1 && (names || unit)) chart.title = names ? name : unit
    chart.color = look.ink
    chart.fontFamily = look.font
    chart.fontSize = Math.round(clamp(Math.min(look.size, size.height / 16), 8, 120))
    return el
  })
  return all.length === 1 ? all[0]! : createGroup({ ...size, children: all })
}

/**
 * The cells beside `but`, as lines, with their columns' names where the table has several;
 * `titled`: the first column is the item's own name and says no column's.
 */
const linesOf = ({ names }: Cells, row: string[], but: number, titled = false): string[] => {
  const own = titled ? Number(but === 0) : -1
  return row.flatMap((text, i) => {
    if (!text || i === but) return []
    return [names?.[i] && row.length > 2 && i !== own ? `${names[i]}: ${text}` : text]
  })
}

/** each figure with its label: one column of figures, or one row of them under their names */
function figureItems(cells: Cells) {
  const { names, rows } = cells
  const columns = rows[0]!.map((_, i) => i).filter((i) => isFigures(rows.map((r) => r[i]!)))
  if (rows.length > 1 && columns.length === 1) {
    const at = columns[0]!
    return {
      items: rows.map((r) => ({
        value: r[at]!,
        label: linesOf(cells, r, at, true).join('\n'),
      })),
      caption: names?.[at] ?? '',
    }
  }
  if (rows.length > 1 || !names || columns.length < 2) return null
  const words = names.map((_, i) => i).filter((i) => rows[0]![i] && !columns.includes(i))
  return {
    items: columns.map((i) => ({ value: rows[0]![i]!, label: names[i]! })),
    caption: words
      .map((i, k) => (k && names[i] ? `${names[i]}: ` : '') + rows[0]![i]!)
      .join(' · '),
  }
}

function figures(cells: Cells, size: Size, look: Look, rtl: boolean): CanvasElement | null {
  const found = figureItems(cells)
  if (!found || found.items.length > MAX_ITEMS) return null
  const { items, caption } = found
  const { width: W, height: H } = size
  const text = (role: TextElement['role'], value: string, box: Partial<TextElement>) =>
    createText({
      text: value,
      role,
      fontFamily: look.font,
      color: look.ink,
      align: rtl ? 'right' : 'left',
      autoHeight: false,
      autofit: 'shrink',
      ...box,
    })
  const top = caption ? H * 0.14 : 0
  const gap = Math.min(W, H) * 0.06
  // the grid whose cells are nearest to 4:3, with few left empty
  const grids = items.map((_, i) => {
    const cols = i + 1
    const lines = Math.ceil(items.length / cols)
    const w = (W - gap * (cols - 1)) / cols
    const h = (H - top - gap * (lines - 1)) / lines
    const empty = cols * lines - items.length
    return { cols, w, h, off: Math.abs(Math.log(w / h / 1.33)) + empty * 0.2 }
  })
  const { cols, w, h } = grids.reduce((a, b) => (b.off < a.off ? b : a))
  const longest = Math.max(...items.map((i) => i.value.length))
  const large = Math.min(h * 0.45, w / (longest * 0.62))
  const small = Math.min(large * 0.5, h * 0.13)
  const rule = Math.max(2, h * 0.015)
  const valueY = rule + h * 0.06
  const labelY = valueY + large * 1.25
  const groups = items.map((item, i) =>
    createGroup({
      role: 'item',
      x: (rtl ? cols - 1 - (i % cols) : i % cols) * (w + gap),
      y: Math.floor(i / cols) * (h + gap),
      width: w,
      height: h,
      children: [
        createShape({ x: 0, y: 0, width: w, height: rule, fill: look.accent }),
        text('stat', item.value, {
          x: 0,
          y: valueY,
          width: w,
          height: large * 1.25,
          fontSize: large,
          fontWeight: 700,
          lineHeight: 1.1,
          color: look.accent,
        }),
        text('stat-label', item.label, {
          x: 0,
          y: labelY,
          width: w,
          height: h - labelY,
          fontSize: small,
        }),
      ],
    }),
  )
  const list = createGroup({
    role: 'collection',
    x: 0,
    y: top,
    width: W,
    height: H - top,
    children: groups,
  })
  if (!caption) return list
  const heading = text('heading', caption, {
    x: 0,
    y: 0,
    width: W,
    height: top * 0.8,
    fontSize: Math.min(small * 1.2, top * 0.55),
    fontWeight: 700,
  })
  return createGroup({ ...size, children: [heading, list] })
}

/** a diagram whose nodes are the rows: the cell of column `at`, the others as its lines */
function diagram(
  layout: SmartArtLayout,
  cells: Cells,
  at: number,
  size: Size,
  look: Look,
  rtl: boolean,
): CanvasElement | null {
  const nodes = cells.rows.map((r) => ({ title: r[at]!, lines: linesOf(cells, r, at) }))
  if (nodes.some((n) => !n.title || n.lines.length > MAX_LINES)) return null
  const outline = createDiagram(
    layout,
    nodes.flatMap((n) => [n.title, ...n.lines]),
    nodes.flatMap((n) => [0, ...n.lines.map(() => 1)]),
  )
  const group = smartArt(layout, size.width, size.height, '', outline)
  const onAccent = contrastRatio('#ffffff', look.accent) >= 3 ? '#ffffff' : '#1a1a1a'
  const shapes = group.children.filter((c) => c.type === 'shape')
  for (const el of group.children) {
    if (el.type === 'shape') Object.assign(el, { fill: look.accent, stroke: look.ground })
    if (el.type !== 'text') continue
    // a timeline's lines stand on the page, under their arrow
    const middle = el.y + el.height / 2
    const inside = shapes.some((s) => s.y < middle && middle < s.y + s.height)
    el.color = inside ? onAccent : look.ink
    el.fontFamily = look.font
    el.autofit = 'shrink'
    if (rtl && el.align === 'left') el.align = 'right'
  }
  return group
}

/** the text boxes in `el` that shrink to fit, for the canvas to check */
export const shrinking = (el: CanvasElement): TextElement[] =>
  el.type === 'group'
    ? el.children.flatMap(shrinking)
    : el.type === 'text' && el.autofit === 'shrink'
      ? [el]
      : []

/** its text fits by the estimate, no smaller than Check design calls an error */
function reads(el: CanvasElement, doc: ArtboardDocument, page: Page): boolean {
  const last = SHRINK_STEPS.at(-1)![0]
  const at = { doc, page, W: doc.width, kind: resolveKind(doc) }
  return shrinking(el).every((t) => {
    refitText(t, estimateMeasurer)
    const scale = t.fontScale ?? 1
    return scale > last && t.fontSize * scale >= minimumSize(at, t.role) * 0.75
  })
}

/** whole px, as every element on a page */
function round(el: CanvasElement): void {
  for (const key of ['x', 'y'] as const) el[key] = Math.round(el[key])
  for (const key of ['width', 'height'] as const) el[key] = Math.max(1, Math.round(el[key]))
  if (el.type === 'text') el.fontSize = Math.max(6, Math.round(el.fontSize))
  if (el.type === 'group') el.children.forEach(round)
}

/** what the new element keeps of the table: how it turns, moves and sits in its parent */
const KEPT = [
  'name',
  'locked',
  'rotation',
  'opacity',
  'animation',
  'animations',
  'depth',
  'reveal',
  'layout',
  'time',
  'responsive',
  'motionBlur',
  'link',
] as const satisfies (keyof TableElement)[]

/**
 * The infographics that hold everything the table `id` on `page` says, each a new element for
 * its place; none for a table too large or with no labels. Reads the document only.
 */
export function infographicsOf(doc: ArtboardDocument, page: Page, id: string): Infographic[] {
  const at = findContainer(page, id)
  const table = at?.list[at.index]
  if (!at || table?.type !== 'table') return []
  const cells = cellsOf(table)
  if (!cells) return []
  // in a group the place is given; on the page a small table's infographic grows
  const free = at.list === page.elements
  const height = pageHeight(doc, page)
  const size = {
    width: Math.round(Math.max(table.width, free ? doc.width * 0.5 : 0)),
    height: Math.round(
      Math.max(table.height, free ? Math.min(height, doc.width * 0.6) * 0.45 : 0),
    ),
  }
  const place = {
    x: free ? clamp(table.x, 0, Math.max(0, doc.width - size.width)) : table.x,
    y: free ? clamp(table.y, 0, Math.max(0, height - size.height)) : table.y,
  }
  const look = lookOf(doc, page, table)
  const rtl = !!table.rtl
  const { rows } = cells
  const columns = rows[0]!.map((_, i) => filled(rows.map((r) => r[i]!)))
  const few = rows.length > 1 && rows.length <= MAX_ITEMS
  const when = columns.findIndex(inTime)
  const words = columns.findIndex((c) => !isFigures(c))
  const told = columns.some((c, i) => i !== when && !isFigures(c))
  const made: Record<InfographicLayout, CanvasElement | null> = {
    chart: charts(cells, size, look),
    figures: figures(cells, size, look, rtl),
    timeline:
      when >= 0 && told && rows.length > 1 && rows.length <= MAX_STEPS
        ? diagram('chevron-process', cells, when, size, look, rtl)
        : null,
    cards: words >= 0 && few ? diagram('basic-list', cells, words, size, look, rtl) : null,
  }
  const kept = JSON.stringify(Object.fromEntries(KEPT.map((key) => [key, table[key]])))
  return INFOGRAPHIC_LAYOUTS.flatMap((layout) => {
    const element = made[layout]
    if (!element) return []
    Object.assign(element, place, JSON.parse(kept))
    round(element)
    fitScriptFonts([{ elements: [element] }])
    return reads(element, doc, page) ? [{ layout, element }] : []
  })
}

/** Puts one in the table's place, in `doc`: `layout`, else the first that suits, if any does. */
export function tableToInfographic(
  doc: ArtboardDocument,
  page: Page,
  id: string,
  layout?: InfographicLayout,
): Infographic | undefined {
  const made = infographicsOf(doc, page, id).find((i) => !layout || i.layout === layout)
  const at = findContainer(page, id)
  if (made && at) at.list.splice(at.index, 1, made.element)
  return made
}
