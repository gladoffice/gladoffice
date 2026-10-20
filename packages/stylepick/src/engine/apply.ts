// SPDX-License-Identifier: Apache-2.0
/** applyStyle: the style written into every element by role and deco (docs/spec/stylepick.md 5.8). */
import {
  textCopies,
  type ArtboardDocument,
  type CanvasElement,
  type Page,
  type TextElement,
} from '@gladoffice/artboard/model'
import type { ColourValues } from '../items/colour'
import { writeChart } from './charts'
import { optionOf } from './data'
import { writeBackground, writeDeco } from './deco'
import { writeFrame } from './frames'
import { writeIcon } from './icons'
import { writeMotion } from './motion'
import { swapOrnament } from './ornaments'
import type { ResolvedStyle } from './resolve'
import { roleRuleOf } from './roles'
import { pageGround, pickSet, rolesOf, type SetName } from './scheme'
import { writeTexture } from './texture'
import { writeCopy, writeTable, writeText, type WriteCtx } from './text'
import { deckTheme } from './theme'

export interface ApplyOptions {
  photoColour?: boolean
  /** 0-based: only these pages (masters skipped); out of range ignored */
  pages?: number[]
}

const TEXT_STYLES = new Set(['heading', 'body', 'quote', 'number', 'label', 'button'])
const skip = (el: CanvasElement, prop: string) => !!el.custom?.includes(prop)

/** Every element in paint order, groups depth-first. */
const flat = (els: CanvasElement[]): CanvasElement[] =>
  els.flatMap((el) => [el, ...(el.type === 'group' ? flat(el.children) : [])])

interface PageResult {
  refit: Set<string>
  reicon: Set<string>
}

function stylePage(
  page: Page,
  doc: ArtboardDocument,
  ctx: WriteCtx,
  photoColour: boolean,
  master: boolean,
): PageResult {
  const out: PageResult = { refit: new Set(), reicon: new Set() }
  // copies are found before any write, by the geometry and words the engine never changes
  const copies = new Map(
    [...textCopies(page, { width: doc.width, height: doc.height })].map(([c, o]) => [c.id, o.id]),
  )
  writeBackground(page, ctx.roles)
  const walk = (els: CanvasElement[], dx: number, dy: number) => {
    els.forEach((el, i) => {
      if (el.type === 'media' || el.deco === 'texture' || el.deco === 'drawing') return
      if (el.deco === 'ornament') {
        els[i] = swapOrnament(el, doc, ctx, { x: dx, y: dy })
        return
      }
      const rule = roleRuleOf(el)
      if (el.type === 'group') {
        if (!rule && el.deco) writeDeco(el, el.deco, ctx)
        else walk(el.children, dx + el.x, dy + el.y)
        return
      }
      if (!rule) {
        if (el.deco) writeDeco(el, el.deco, ctx)
        return
      }
      const role = rule.style
      if (role && TEXT_STYLES.has(role) && el.type === 'text') {
        if (writeText(el, rule, ctx)) out.refit.add(el.id)
      } else if (role === 'frame' && el.type === 'image') writeFrame(el, ctx, photoColour)
      else if (role === 'icon' && el.type === 'image') {
        if (writeIcon(el, ctx)) out.reicon.add(el.id)
      } else if (role === 'chart' && el.type === 'chart') writeChart(el, ctx)
      else if (role === 'chart' && el.type === 'table') {
        if (writeTable(el, ctx)) out.refit.add(el.id)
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
  writeTexture(page, doc, ctx, master)
  writeMotion(page, ctx)
  return out
}

export function applyStyle(
  input: ArtboardDocument,
  style: ResolvedStyle,
  options: ApplyOptions = {},
): { doc: ArtboardDocument; refit: string[]; reicon: string[] } {
  const doc = structuredClone(input)
  const photoColour = options.photoColour ?? input.style?.photoColour ?? false
  const colour = style.values.colour
  const previous = input.style
    ? (optionOf('colour', input.style.items.colour)?.values as ColourValues | undefined)
    : undefined
  const lineScale = Math.max(1, doc.width / 1000)
  const chosen = options.pages ? new Set(options.pages) : null
  const targets: [Page, boolean][] = [
    ...doc.pages.filter((_, i) => !chosen || chosen.has(i)).map((p): [Page, boolean] => [p, false]),
    ...(chosen ? [] : (doc.masters ?? []).map((m): [Page, boolean] => [m.page, true])),
  ]
  const refit: string[] = []
  const reicon: string[] = []
  const sets: SetName[] = []
  for (const [page, master] of targets) {
    const set = pickSet(pageGround(page, doc), colour, previous)
    if (!master) sets.push(set)
    const ctx: WriteCtx = { roles: rolesOf(colour, set), style, page, skip, lineScale }
    const r = stylePage(page, doc, ctx, photoColour, master)
    for (const el of flat(page.elements)) {
      if (r.refit.has(el.id)) refit.push(el.id)
      if (r.reicon.has(el.id)) reicon.push(el.id)
    }
  }
  doc.style = {
    id: style.id,
    items: { ...style.items },
    version: style.version,
    ...(photoColour ? { photoColour: true } : {}),
  }
  if (doc.kind === 'deck') {
    const dark = sets.filter((s) => s === 'dark').length
    doc.theme = deckTheme(style, rolesOf(colour, dark > sets.length - dark ? 'dark' : 'light'))
  }
  return { doc, refit, reicon }
}
