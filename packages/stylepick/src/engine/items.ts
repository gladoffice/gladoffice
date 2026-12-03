// SPDX-License-Identifier: Apache-2.0
/**
 * Items one at a time, with no style (docs/spec/stylepick.md 5.9): `applyItems` writes only the
 * properties the chosen items own, by the 5.8 write maps, and records the choice per item.
 */
import type { ArtboardDocument, CanvasElement, DocTheme, Page } from '@gladoffice/artboard/model'
import version from '../../data/items/version.json'
import type { ColourValues } from '../items/colour'
import { luminance } from '../core/color'
import {
  COLOUR_ROLES,
  type ChartValues,
  type IconValues,
  type LineValues,
  type ShapeValues,
} from '../items/types'
import { allPages, writePages } from './apply'
import { paintShaders } from './stacks'
import { optionScheme } from './dark'
import { DESIGN_ITEMS, designOf, type DesignItem } from './design'
import { pageGround, parseColour, rolesOf } from './scheme'
import { deckTheme } from './theme'
import { statesOf } from './states'
import type { ResolvedStyle } from './types'

export { DESIGN_ITEMS, designOf, type DesignItem, type DesignRecord } from './design'
export type ItemValues = { [I in DesignItem]: ResolvedStyle['values'][I] }
export type ItemChoice = Partial<{ [I in DesignItem]: { id: string; values: ItemValues[I] } }>

export interface ItemOptions {
  /** 0-based: only these pages (masters skipped) */
  pages?: number[]
  /** the values of the document's recorded colour option (rule 1 of 5.8.3, and the colour other items paint with) */
  previousColour?: ColourValues
  /** the values of the other recorded options, so an item can paint or outline with them */
  current?: Partial<Omit<ItemValues, 'colour'>>
  photoColour?: boolean
}

// Stand-ins for items neither chosen nor recorded. Only their colour roles can reach the
// document (a new outline's colour, an icon's tint); everything else they would write is dropped.
const FACE = { family: '', weight: 400 }
const LINES: LineValues = {
  strokeStyle: 'solid',
  width: { divider: 1, border: 1, ornamentLine: 1, connector: 1 },
  caps: 'butt',
  role: 'line',
}
const SHAPES: ShapeValues = { radius: 0, mask: 'none' }
const ICONS: IconValues = { library: 'lucide', weight: 'regular', role: 'primary' }
const CHARTS: ChartValues = {
  seriesRoles: ['primary', 'accent', 'accent2', 'muted'],
  lineWidth: 2,
  barRadius: 0,
  gridlines: false,
  gridRole: 'line',
  fontRole: 'muted',
  fontSize: 12,
  dataLabels: false,
  marker: 'none',
}
const STAND_IN = {
  fonts: {
    heading: FACE,
    body: FACE,
    scripts: new Proxy({}, { get: () => ({ heading: FACE, body: FACE }) }),
  },
  lines: LINES,
  shapes: SHAPES,
  icons: ICONS,
  charts: CHARTS,
  photos: {},
  motion: { entrance: {}, duration: {}, stagger: 0 },
} as unknown as Omit<ItemValues, 'colour'>

/**
 * Without a known colour: one ink for every role, the page's most used text colour, so a colour
 * an item adds (a new outline or tint) never depends on the item's role choice, and the round
 * trip holds (5.9).
 */
function pageColour(page: Page, doc: ArtboardDocument): ColourValues {
  const n = new Map<string, number>()
  for (const t of flat(page.elements))
    if (t.type === 'text') {
      const hex = parseColour(t.color)?.hex
      if (hex) n.set(hex, (n.get(hex) ?? 0) + t.text.length)
    }
  const ground = parseColour(pageGround(page, doc))?.hex ?? '#ffffff'
  const ink =
    [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ??
    (luminance(ground) < 0.179 ? '#ffffff' : '#111111')
  const set = Object.fromEntries(COLOUR_ROLES.map((r) => [r, ink])) as ColourValues['light']
  return { light: set, dark: set }
}

const flat = (els: CanvasElement[]): CanvasElement[] =>
  els.flatMap((el) => [el, ...(el.type === 'group' ? flat(el.children) : [])])

type Owner = DesignItem | 'runs' | 'rows' | 'chart'
const STROKE = new Set([
  'stroke',
  'strokeWidth',
  'strokeStyle',
  'strokeCompound',
  'strokeKind',
  'strokeParams',
  'strokeGradient',
  'strokeCap',
])

/** The item that owns a property the write maps touch; null: no item writes it. */
export function ownerOf(el: CanvasElement, prop: string): Owner | null {
  if (prop === 'animation' || prop === 'animations') return 'motion'
  switch (el.type) {
    case 'text':
      if (prop === 'fontFamily' || prop === 'fontWeight') return 'fonts'
      if (prop === 'color' || prop === 'bulletColor') return 'colour'
      return prop === 'paragraphs' ? 'runs' : null
    case 'table':
      if (prop === 'fontFamily') return 'fonts'
      if (prop === 'color' || prop === 'borderColor') return 'colour'
      return prop === 'rows' ? 'rows' : null
    case 'chart':
      return prop === 'chart' ? 'chart' : null
    case 'image':
      if (prop === 'generated') return 'icons'
      if (['mask', 'radius', 'borderColor', 'borderWidth', 'shadow', 'glow'].includes(prop))
        return 'shapes'
      return prop === 'filters' || prop === 'recolor' ? 'photos' : null
    case 'shape':
    case 'line': {
      const lined = el.deco === 'divider' || el.deco === 'connector'
      if (prop === 'fill' || prop === 'fillPattern') return lined ? 'lines' : 'colour'
      if (prop === 'fillSketch') return 'lines'
      if (STROKE.has(prop))
        return el.deco === 'card' ? 'shapes' : el.deco === 'accent' ? 'colour' : 'lines'
      return ['shapeId', 'adjust', 'shadow', 'glow', 'plateCorners'].includes(prop)
        ? 'shapes'
        : null
    }
    default:
      return null
  }
}

const isColour = (v: unknown) => typeof v === 'string' && parseColour(v) !== null
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

/** `w`, with each colour that `o` already had at the same place kept. */
function keepColours(o: unknown, w: unknown): unknown {
  if (isColour(o) && isColour(w)) return o
  if (isObject(o) && isObject(w)) {
    const out: Record<string, unknown> = Array.isArray(w) ? ([...w] as never) : { ...w }
    for (const k of Object.keys(w)) out[k] = keepColours(o[k], w[k])
    return out
  }
  return w
}

/** `o`, with each colour replaced by the one `w` has at the same place. */
function takeColours(o: unknown, w: unknown): unknown {
  if (isColour(o) && isColour(w)) return w
  if (isObject(o) && isObject(w)) {
    const out: Record<string, unknown> = Array.isArray(o) ? ([...o] as never) : { ...o }
    for (const k of Object.keys(o)) out[k] = takeColours(o[k], w[k])
    return out
  }
  return o
}

interface Gate {
  chosen: ReadonlySet<DesignItem>
  /** colour is chosen or recorded: colours written with it are right */
  colourKnown: boolean
}

/** The value of a property owned by `owner`, from the original `o` and the full write `w`. */
function gated(owner: DesignItem, o: unknown, w: unknown, g: Gate): unknown {
  if (owner === 'colour') return g.chosen.has('colour') ? w : o
  if (g.chosen.has(owner)) return g.colourKnown ? w : keepColours(o, w)
  return g.chosen.has('colour') ? takeColours(o, w) : o
}

type Run = { color?: string; fontFamily?: string }
type Para = { runs: Run[] }

/** Run fonts with fonts, run colours with colour; runs are never added or dropped. */
function mergeRuns(o: Para[] | undefined, w: Para[] | undefined, g: Gate): Para[] | undefined {
  if (!o || !w) return o
  return o.map((p, i) => ({
    ...p,
    runs: p.runs.map((r, j) => {
      const wr = w[i]?.runs[j] ?? r
      const out = { ...r }
      if (g.chosen.has('fonts') && 'fontFamily' in r) out.fontFamily = wr.fontFamily
      if (g.chosen.has('colour') && 'color' in r) out.color = wr.color
      return out
    }),
  }))
}

function mergeProp(o: CanvasElement, w: CanvasElement, prop: string, g: Gate): unknown {
  const ov = (o as unknown as Record<string, unknown>)[prop]
  const wv = (w as unknown as Record<string, unknown>)[prop]
  const owner = ownerOf(o, prop)
  if (owner === null) return ov
  if (owner === 'runs') return mergeRuns(ov as Para[], wv as Para[], g)
  if (owner === 'rows') {
    type Row = { cells: { paragraphs?: Para[] }[] }
    const rows = (g.chosen.has('colour') ? takeColours(ov, wv) : ov) as Row[]
    return rows.map((row, i) => ({
      ...row,
      cells: row.cells.map((cell, j) => ({
        ...cell,
        paragraphs: mergeRuns(
          (ov as Row[])[i]!.cells[j]!.paragraphs,
          (wv as Row[])[i]?.cells[j]?.paragraphs,
          { ...g, chosen: new Set([...g.chosen].filter((x) => x === 'fonts')) },
        ),
      })),
    }))
  }
  if (owner === 'chart') {
    const chart = gated('charts', ov, wv, g) as { fontFamily?: string }
    const font = (g.chosen.has('fonts') ? wv : ov) as { fontFamily?: string }
    return { ...chart, fontFamily: font.fontFamily }
  }
  return gated(owner, ov, wv, g)
}

function mergeElement(o: CanvasElement, w: CanvasElement, g: Gate): CanvasElement {
  const out = { ...o } as unknown as Record<string, unknown>
  for (const prop of new Set([...Object.keys(o), ...Object.keys(w)])) {
    if (prop === 'children') continue
    const v = mergeProp(o, w, prop, g)
    if (v === undefined) delete out[prop]
    else out[prop] = v
  }
  if (o.type === 'group' && w.type === 'group')
    out.children = o.children.map((c, i) => mergeElement(c, w.children[i] ?? c, g))
  return out as unknown as CanvasElement
}

function mergePage(o: Page, w: Page, g: Gate): Page {
  const out = {
    ...o,
    elements: o.elements.map((el, i) => mergeElement(el, w.elements[i] ?? el, g)),
  }
  if (g.chosen.has('colour')) out.background = w.background
  if (g.chosen.has('motion')) {
    if (w.transition) out.transition = w.transition
    else delete out.transition
  }
  return out
}

/**
 * Writes the chosen items (one or several) into a copy of `doc`, and only them: texture,
 * ornaments, layout and every property another item owns stay as they are.
 */
export function applyItems(
  input: ArtboardDocument,
  choice: ItemChoice,
  given: ItemOptions = {},
): { doc: ArtboardDocument; refit: string[]; reicon: string[] } {
  const chosen = new Set(DESIGN_ITEMS.filter((item) => choice[item]))
  const record = designOf(input)
  // a recorded option imported from a DESIGN.md carries its values (stylepick.md 8.1)
  const imported = Object.fromEntries(
    Object.entries(record.imported ?? {}).filter(
      ([item, o]) => o && record.items[item as DesignItem] === o.id,
    ),
  )
  const own = (item: 'colour' | 'fonts' | 'shapes') => imported[item]?.values
  const options: ItemOptions = {
    ...given,
    ...(!given.previousColour && own('colour')
      ? { previousColour: own('colour') as ColourValues }
      : {}),
    current: {
      ...(own('fonts') ? { fonts: own('fonts') } : {}),
      ...(own('shapes') ? { shapes: own('shapes') } : {}),
      ...given.current,
    } as ItemOptions['current'],
  }
  const photoColour = options.photoColour ?? record.photoColour ?? false
  const colour = choice.colour?.values ?? options.previousColour
  const values = { ...STAND_IN, ...options.current } as Record<string, unknown>
  for (const item of chosen) values[item] = choice[item]!.values
  const style = {
    id: '',
    name: { en: input.theme?.name ?? input.name },
    version: version.version,
    items: {},
    values: { ...values, colour: colour ?? pageColour(input.pages[0]!, input) },
  } as unknown as ResolvedStyle
  const written = writePages(input, style, {
    photoColour,
    decor: false,
    ...(options.pages ? { pages: options.pages } : {}),
    ...(options.previousColour ? { previousColour: options.previousColour } : {}),
    ...(colour ? {} : { colourFor: (page: Page) => pageColour(page, input) }),
  })
  const g: Gate = { chosen, colourKnown: !!colour }
  const doc = structuredClone(input)
  doc.pages = input.pages.map((p, i) => mergePage(p, written.doc.pages[i]!, g))
  if (input.masters)
    doc.masters = input.masters.map((m, i) => ({
      ...m,
      page: mergePage(m.page, written.doc.masters![i]!.page, g),
    }))
  // a shader background keeps up with the colours its page took (5.8.5)
  if (chosen.has('colour')) paintShaders(allPages(doc), written.shaders)
  if (doc.kind === 'deck' && (chosen.has('colour') || chosen.has('fonts'))) {
    const dark = written.sets.filter((s) => s === 'dark').length
    const set = dark > written.sets.length - dark ? 'dark' : 'light'
    const next: DocTheme = deckTheme(style, rolesOf(style.values.colour, set))
    doc.theme = {
      ...(input.theme ?? next),
      ...(chosen.has('colour') ? { colors: next.colors } : {}),
      ...(chosen.has('fonts') ? { fonts: next.fonts } : {}),
    }
  }
  // the option's two sets are the document's scheme (5.10)
  if (choice.colour) doc.colorScheme = optionScheme(choice.colour.values, written.sets)
  doc.design = {
    items: {
      ...record.items,
      ...Object.fromEntries([...chosen].map((item) => [item, choice[item]!.id])),
    },
    version: version.version,
    ...(photoColour ? { photoColour: true } : {}),
  }
  // hover and press follow the motion and the shapes (5.8.8, Interaction states)
  const states =
    chosen.has('motion') || chosen.has('shapes')
      ? statesOf(
          doc.design.items.motion,
          values.motion as ItemValues['motion'],
          values.shapes as ItemValues['shapes'],
        )
      : record.states
  if (states) doc.design.states = states
  // an imported option stays recorded while its item still names it
  const kept = Object.fromEntries(
    Object.entries(imported).filter(([item, o]) => doc.design!.items[item as DesignItem] === o!.id),
  )
  if (Object.keys(kept).length) doc.design.imported = kept
  const before = new Map(flat(input.pages.flatMap((p) => p.elements)).map((el) => [el.id, el]))
  const after = flat(doc.pages.flatMap((p) => p.elements))
  const changed = (prop: 'generated') =>
    after
      .filter(
        (el) =>
          JSON.stringify((el as never)[prop]) !==
          JSON.stringify((before.get(el.id) as never)?.[prop]),
      )
      .map((el) => el.id)
  return {
    doc,
    refit: chosen.has('fonts') ? written.refit : [],
    reicon: chosen.has('icons') || chosen.has('colour') ? changed('generated') : [],
  }
}
