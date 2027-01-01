// SPDX-License-Identifier: Apache-2.0
// The properties a user set by hand (docs/spec/template-semantics.md, Visual styles): an
// edit that changes an element's look adds the changed properties to its `custom` list,
// which a visual style then leaves as they are. Only user edits (the editor's element
// updates and the AI's design ops) record them; templates, keeping content, themes and
// Recolor do not. A page records its transition the same way (animation/effects.ts), and
// its background (utils/background.ts).
import {
  NEUTRAL_FILTERS,
  type CanvasElement,
  type ChartData,
  type ImageElement,
  type ImageFilters,
  type Page,
  type ShapeElement,
  type TableCell,
  type TableRow,
  type TextElement,
} from '../types'

/** the look of an element: what a style writes and a user edit marks as the user's own */
export const LOOK_KEYS = [
  // colours, fills and outlines
  'fill',
  'fillImage',
  'fillPattern',
  'fillSketch',
  'stroke',
  'strokeWidth',
  'strokeStyle',
  'strokeGradient',
  'strokeCap',
  'strokeJoin',
  'strokeCompound',
  'strokeKind',
  'strokeParams',
  'strokePasses',
  'startCap',
  'endCap',
  'color',
  'backgroundColor',
  'strokeColor',
  'bulletColor',
  'borderColor',
  'borderWidth',
  'opacity',
  // fonts
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStretch',
  'fontVariation',
  'italic',
  'underline',
  'strike',
  'letterSpacing',
  'lineHeight',
  'textTransform',
  // shapes and frames
  'radius',
  'mask',
  'shadow',
  'glow',
  'softEdge',
  'reflection',
  'bevel',
  // motion
  'animation',
  'animations',
  // photos
  'filters',
  'recolor',
  // icons (any change: the icon is the user's own), shape adjustments, and the look of
  // charts and table cells (their data and text do not count)
  'generated',
  'adjust',
  'chart',
  'rows',
] as const

/** a text's runs' own formatting, as the custom name */
const RUNS = 'runs'

interface Look {
  values: Map<string, string>
  /** `chart` and `rows`: the look of each series or cell, in order */
  parts: Map<string, string[]>
  runs: Set<string>
  alt?: string
  src?: string
}

/** a paragraph list's distinct formatting: paragraph settings and run styles, text left out */
function formats(paragraphs: TextElement['paragraphs']): string[] {
  const out = new Set<string>()
  for (const { runs, ...para } of paragraphs ?? []) {
    if (Object.keys(para).length) out.add(JSON.stringify(para))
    for (const { text: _text, href: _href, ...style } of runs)
      if (Object.keys(style).length) out.add(JSON.stringify(style))
  }
  return [...out].sort()
}

const cellLook = (c: TableCell) =>
  JSON.stringify([c.fill, c.verticalAlign, c.borders, formats(c.paragraphs)])

/** a chart's look: its options, then each series' colours (data, titles left out) */
function chartLook(chart: ChartData): string[] {
  const { categories: _c, series, title: _t, axisTitles: _a, ...options } = chart
  return [
    JSON.stringify(options),
    ...series.map((s) =>
      JSON.stringify([
        s.color,
        [...new Set(s.pointColors?.filter(Boolean))].sort(),
        s.plot,
        s.secondary,
      ]),
    ),
  ]
}

/** properties that hold content as well as a look: only the look parts are compared */
const PARTS: Record<string, { of: (v: never) => string[]; plain: string }> = {
  chart: { of: chartLook, plain: JSON.stringify([null, [], null, null]) },
  rows: {
    of: (rows: TableRow[]) => rows.flatMap((r) => r.cells.map(cellLook)),
    plain: JSON.stringify([null, null, null, []]),
  },
}

/**
 * Whether the look parts changed: part by part when there are as many as before; when
 * series, rows or columns were added or taken away, only a look that was not there before
 * counts (a new plain cell or series does not)
 */
function partsChanged(before: string[] = [], after: string[] = [], plain: string): boolean {
  if (before.length === after.length) return after.some((p, i) => p !== before[i])
  const had = new Set(before)
  return after.some((p) => p !== plain && !had.has(p))
}

/** the distinct formatting a text's runs carry over the box's (links aside) */
function runStyles(el: CanvasElement): Set<string> {
  const out = new Set<string>()
  if (el.type !== 'text' || !el.paragraphs) return out
  for (const p of el.paragraphs)
    for (const { text: _text, href: _href, ...style } of p.runs) {
      const keys = Object.keys(style).sort()
      if (keys.length)
        out.add(JSON.stringify(keys.map((k) => [k, (style as Record<string, unknown>)[k]])))
    }
  return out
}

function lookOf(el: CanvasElement): Look {
  const values = new Map<string, string>()
  const parts = new Map<string, string[]>()
  const own = el as unknown as Record<string, unknown>
  for (const k of LOOK_KEYS) {
    if (own[k] === undefined) continue
    if (PARTS[k]) parts.set(k, PARTS[k].of(own[k] as never))
    else values.set(k, JSON.stringify(own[k]))
  }
  const { alt, src } = el as ImageElement
  return { values, parts, runs: runStyles(el), alt, src }
}

/** each element of a subtree by id, with its look */
function looks(el: CanvasElement, out = new Map<string, Look>()): Map<string, Look> {
  out.set(el.id, lookOf(el))
  if (el.type === 'group') for (const c of el.children) looks(c, out)
  return out
}

/** add the properties whose value differs from `before` to the element's custom list */
function mark(el: CanvasElement, before: Look) {
  const after = lookOf(el)
  const changed = LOOK_KEYS.filter((k) =>
    PARTS[k]
      ? partsChanged(before.parts.get(k), after.parts.get(k), PARTS[k].plain)
      : before.values.get(k) !== after.values.get(k),
  )
  if ([...after.runs].some((s) => !before.runs.has(s))) changed.push(RUNS as never)
  // a text that came with another picture is not one written by hand
  if (el.type === 'image' && after.alt !== before.alt && after.src === before.src)
    changed.push('alt' as never)
  markCustom(el, ...changed)
  if (el.type === 'shape' && el.swatch) dropSwatchRefs(el, changed)
}

/**
 * A native SVG asset's shape recoloured by hand leaves its swatch: the fill's (and the
 * gradient stops') or the outline's reference goes (docs/spec/svg-asset-library.md, 11).
 */
function dropSwatchRefs(el: ShapeElement, changed: readonly string[]) {
  const fill = changed.includes('fill')
  const stroke = changed.includes('stroke') || changed.includes('strokeGradient')
  if (!fill && !stroke) return
  const swatch = { ...el.swatch }
  if (fill) {
    delete swatch.fill
    delete swatch.stops
  }
  if (stroke) delete swatch.stroke
  if (Object.keys(swatch).length) el.swatch = swatch
  else delete el.swatch
}

/** add property names to an element's or a page's custom list, once each */
export function markCustom(target: { custom?: string[] }, ...keys: string[]): void {
  const custom = new Set(target.custom ?? [])
  const size = custom.size
  for (const k of keys) custom.add(k)
  if (custom.size !== size) target.custom = [...custom]
}

/** take a property name off an element's or a page's custom list */
export function unmarkCustom(target: { custom?: string[] }, key: string): void {
  if (!target.custom?.includes(key)) return
  const rest = target.custom.filter((k) => k !== key)
  if (rest.length) target.custom = rest
  else delete target.custom
}

/**
 * Record what an edit by hand changed: the look properties it changed on the element and
 * on the elements inside it (a group) join their `custom` lists. Works on immer drafts.
 */
export function recordHandEdit(el: CanvasElement, edit: (el: CanvasElement) => void): void {
  const before = looks(el)
  edit(el)
  markChanges(el, before)
}

/** a snapshot of an element's (and its children's) look, for `markChanges` */
export const lookSnapshot = (el: CanvasElement): Map<string, Look> => looks(el)

/** mark the look properties changed since `before` (`lookSnapshot`) as the user's own */
export function markChanges(el: CanvasElement, before: Map<string, Look>): void {
  const visit = (e: CanvasElement) => {
    const was = before.get(e.id)
    if (was) mark(e, was)
    if (e.type === 'group') e.children.forEach(visit)
  }
  visit(el)
}

const neutral = (f: ImageFilters) =>
  (Object.keys(NEUTRAL_FILTERS) as (keyof ImageFilters)[]).every((k) => f[k] === NEUTRAL_FILTERS[k])

/**
 * An imported page (PowerPoint): its animations, picture filters and recolour and its
 * transition were set by hand in the other app, so they are marked as the user's own.
 */
export function markImported(page: Page): void {
  if (page.transition) markCustom(page, 'transition')
  const visit = (el: CanvasElement) => {
    const keys: string[] = []
    if (el.animation) keys.push('animation')
    if (el.animations?.length) keys.push('animations')
    if (el.type === 'image') {
      if (el.filters && !neutral(el.filters)) keys.push('filters')
      if (el.recolor) keys.push('recolor')
    }
    if (keys.length) markCustom(el, ...keys)
    if (el.type === 'group') el.children.forEach(visit)
  }
  page.elements.forEach(visit)
}
