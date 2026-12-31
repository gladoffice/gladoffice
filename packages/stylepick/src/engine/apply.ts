// SPDX-License-Identifier: Apache-2.0
/** applyStyle: the style written into every element by role and deco (docs/spec/stylepick.md 5.8). */
import {
  textCopies,
  wcagScale,
  type ArtboardDocument,
  type CanvasElement,
  type Page,
  type TextElement,
} from '@gladoffice/artboard/model'
import type { ColourValues } from '../items/colour'
import { writeChart } from './charts'
import { keepPlateCorners, writeBackground, writeDeco, writePlates } from './deco'
import { writeFrame } from './frames'
import { writeIcon } from './icons'
import { writeMotion } from './motion'
import { swapOrnament } from './ornaments'
import type { ResolvedStyle } from './types'
import { roleRuleOf } from './roles'
import {
  backdropElement,
  coversPage,
  pageGround,
  parseColour,
  pickSet,
  rolesOf,
  type SetName,
} from './scheme'
import { writeTexture } from './texture'
import { fillsBefore, paintShaders, shaderKey, standApart, writeShader } from './stacks'
import { optionScheme } from './dark'
import { writeCopy, writeTable, writeText, type WriteCtx } from './text'
import { DESIGN_ITEMS, designOf } from './design'
import { deckTheme } from './theme'
import { statesOf } from './states'

export interface ApplyOptions {
  photoColour?: boolean
  /** 0-based: only these pages (masters skipped); out of range ignored */
  pages?: number[]
  /** the values of the colour option the document had (`doc.design.items.colour`) */
  previousColour?: ColourValues
}

const TEXT_STYLES = new Set(['heading', 'body', 'quote', 'number', 'label', 'button'])
const skip = (el: CanvasElement, prop: string) => !!el.custom?.includes(prop)

/** Every element in paint order, groups depth-first. */
const flat = (els: CanvasElement[]): CanvasElement[] =>
  els.flatMap((el) => [el, ...(el.type === 'group' ? flat(el.children) : [])])

interface PageResult {
  refit: Set<string>
  reicon: Set<string>
  /** shader backgrounds' new colours (stacks.ts `shaderKey`) */
  shaders: Map<string, string>
}

/** A panel: a card, or a ground shape that does not cover the page. */
const isPanel = (el: CanvasElement, page: Page, doc: ArtboardDocument) =>
  el.deco === 'card' || (el.deco === 'ground' && el.type === 'shape' && !coversPage(el, page, doc))

/** The colour a panel shows: its fill, a group card's first shape's (gradient: first stop). */
function panelFill(el: CanvasElement): string | null {
  const shape = el.type === 'group' ? flat(el.children).find((c) => c.type === 'shape') : el
  if (shape?.type !== 'shape') return null
  return typeof shape.fill === 'string' ? shape.fill : (shape.fill.stops[0]?.color ?? null)
}

/**
 * Each panel's set, read from its colour before any write (5.8.3 against the panel's role colour);
 * a translucent panel (alpha < 0.5) takes the set of what it lies on.
 */
function panelSets(page: Page, doc: ArtboardDocument, ctx: WriteCtx, pageSet: SetName) {
  const sets = new Map<CanvasElement, SetName>()
  const colour = ctx.style.values.colour
  for (const el of flat(page.elements)) {
    if (!isPanel(el, page, doc)) continue
    const fill = parseColour(panelFill(el) ?? '')
    if (fill && fill.alpha >= 0.5)
      sets.set(
        el,
        pickSet(fill.hex, colour, ctx.previous, el.deco === 'card' ? 'surface' : 'ground'),
      )
    else {
      const under = backdropElement(el, page)
      sets.set(el, (under && sets.get(under)) ?? pageSet)
    }
  }
  return sets
}

function stylePage(
  page: Page,
  doc: ArtboardDocument,
  ctx: WriteCtx,
  photoColour: boolean,
  master: boolean,
  pageSet: SetName,
  decor: boolean,
): PageResult {
  const sets = panelSets(page, doc, ctx, pageSet)
  const colour = ctx.style.values.colour
  /** A panel writes in its own set, and so does whatever lies on it; the rest in the page's. */
  const ctxOf = (el: CanvasElement): WriteCtx => {
    const under = sets.has(el) ? el : backdropElement(el, page)
    const set = (under && sets.get(under)) ?? pageSet
    return set === pageSet ? ctx : { ...ctx, roles: rolesOf(colour, set) }
  }
  const before = fillsBefore(page)
  const out: PageResult = { refit: new Set(), reicon: new Set(), shaders: new Map() }
  // copies are found before any write, by the geometry and words the engine never changes
  const copies = new Map(
    [...textCopies(page, { width: doc.width, height: doc.height })].map(([c, o]) => [c.id, o.id]),
  )
  writeBackground(page, ctx.roles)
  /** A picture covering at least 80 % of the page is its background (5.8.4): no frame. */
  const fullBleed = (el: CanvasElement, dx: number, dy: number) => {
    const w = doc.width
    const h = page.height ?? doc.height
    const ix = Math.max(0, Math.min(w, dx + el.x + el.width) - Math.max(0, dx + el.x))
    const iy = Math.max(0, Math.min(h, dy + el.y + el.height) - Math.max(0, dy + el.y))
    return ix * iy >= 0.8 * w * h
  }
  const walk = (els: CanvasElement[], dx: number, dy: number) => {
    els.forEach((el, i) => {
      if (el.type === 'media' || el.deco === 'texture' || el.deco === 'drawing') return
      if (el.deco === 'ornament') {
        if (decor) els[i] = swapOrnament(el, doc, ctx, { x: dx, y: dy })
        return
      }
      const rule = roleRuleOf(el)
      if (el.type === 'group') {
        if (!rule && el.deco) writeDeco(el, el.deco, ctxOf(el))
        else {
          keepPlateCorners(el, ctx)
          walk(el.children, dx + el.x, dy + el.y)
          writePlates(el, ctx)
        }
        return
      }
      if (!rule) {
        if (!el.deco) return
        const own = ctxOf(el)
        writeDeco(el, el.deco, own)
        if (el.type !== 'shape') return
        if (el.deco === 'accent') standApart(el, page, before, own)
        const colors = writeShader(el, before.get(el), own.roles)
        if (colors) out.shaders.set(shaderKey(page, el), colors)
        return
      }
      const role = rule.style
      if (role && TEXT_STYLES.has(role) && el.type === 'text') {
        if (writeText(el, rule, ctxOf(el))) out.refit.add(el.id)
      } else if (role === 'frame' && el.type === 'image')
        writeFrame(el, ctxOf(el), photoColour, fullBleed(el, dx, dy))
      else if (role === 'icon' && el.type === 'image') {
        if (writeIcon(el, ctxOf(el))) out.reicon.add(el.id)
      } else if (role === 'chart' && el.type === 'chart') writeChart(el, ctxOf(el))
      else if (role === 'chart' && el.type === 'table') {
        if (writeTable(el, ctxOf(el))) out.refit.add(el.id)
      }
    })
  }
  walk(page.elements, 0, 0)
  const byId = new Map(flat(page.elements).map((el) => [el.id, el]))
  for (const [copyId, originalId] of copies) {
    const copy = byId.get(copyId) as TextElement | undefined
    const original = byId.get(originalId) as TextElement | undefined
    if (copy && original && writeCopy(copy, original, ctx)) out.refit.add(copy.id)
  }
  if (decor && !master) {
    // the texture and ornaments options it wrote, for the style check (5.9); a texture the
    // user set is not the style's
    const textured = writeTexture(page, doc, ctx)
    page.decor = {
      ...(textured ? { texture: ctx.style.items.texture } : {}),
      ornaments: ctx.style.items.ornaments,
    }
  }
  writeMotion(page, ctx)
  return out
}

export function applyStyle(
  input: ArtboardDocument,
  style: ResolvedStyle,
  options: ApplyOptions = {},
): { doc: ArtboardDocument; refit: string[]; reicon: string[] } {
  const photoColour = options.photoColour ?? designOf(input).photoColour ?? false
  const { doc, refit, reicon, sets, shaders } = writePages(input, style, {
    ...options,
    photoColour,
  })
  paintShaders(allPages(doc), shaders)
  const colour = style.values.colour
  // the same record applyItems keeps: the design items of the style
  doc.design = {
    items: Object.fromEntries(DESIGN_ITEMS.map((item) => [item, style.items[item]])),
    version: style.version,
    ...(photoColour ? { photoColour: true } : {}),
    states: statesOf(style.items.motion, style.values.motion, style.values.shapes),
  }
  if (doc.kind === 'deck') {
    const dark = sets.filter((s) => s === 'dark').length
    doc.theme = deckTheme(style, rolesOf(colour, dark > sets.length - dark ? 'dark' : 'light'))
  }
  // the colour's two sets are the document's scheme (5.10)
  doc.colorScheme = optionScheme(colour, sets)
  return { doc, refit, reicon }
}

/**
 * Every targeted page (and, for the whole document, every master) written with `style`;
 * texture and ornaments only with `decor`. `colourFor` gives a page its colour option when the
 * style's own does not apply (items written without a known colour, 5.9).
 */
export function writePages(
  input: ArtboardDocument,
  style: ResolvedStyle,
  options: ApplyOptions & {
    photoColour: boolean
    decor?: boolean
    colourFor?: (page: Page) => ColourValues
  },
): {
  doc: ArtboardDocument
  refit: string[]
  reicon: string[]
  sets: SetName[]
  shaders: Map<string, string>
} {
  const doc = structuredClone(input)
  const { photoColour, decor = true } = options
  // the document's previous colour option, fetched by the caller (rule 1 of 5.8.3); without it
  // rule 1 is skipped
  const previous = options.previousColour
  const lineScale = Math.max(1, doc.width / 1000)
  const chosen = options.pages ? new Set(options.pages) : null
  const targets: [Page, boolean][] = [
    ...doc.pages.filter((_, i) => !chosen || chosen.has(i)).map((p): [Page, boolean] => [p, false]),
    ...(chosen ? [] : (doc.masters ?? []).map((m): [Page, boolean] => [m.page, true])),
  ]
  const refit: string[] = []
  const reicon: string[] = []
  const sets: SetName[] = []
  const shaders = new Map<string, string>()
  for (const [page, master] of targets) {
    const colour = options.colourFor?.(page) ?? style.values.colour
    const set = pickSet(pageGround(page, doc), colour, previous)
    if (!master) sets.push(set)
    const own = colour === style.values.colour ? style : withColour(style, colour)
    const ctx: WriteCtx = {
      roles: rolesOf(colour, set),
      style: own,
      page,
      skip,
      lineScale,
      previous,
      textScale: wcagScale(doc, page),
    }
    const r = stylePage(page, doc, ctx, photoColour, master, set, decor)
    for (const [k, v] of r.shaders) shaders.set(k, v)
    for (const el of flat(page.elements)) {
      if (r.refit.has(el.id)) refit.push(el.id)
      if (r.reicon.has(el.id)) reicon.push(el.id)
    }
  }
  return { doc, refit, reicon, sets, shaders }
}

/** Every page of `doc` and of its masters. */
export const allPages = (doc: ArtboardDocument): Page[] => [
  ...doc.pages,
  ...(doc.masters ?? []).map((m) => m.page),
]

const withColour = (style: ResolvedStyle, colour: ColourValues): ResolvedStyle => ({
  ...style,
  values: { ...style.values, colour },
})
