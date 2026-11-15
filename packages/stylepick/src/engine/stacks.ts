// SPDX-License-Identifier: Apache-2.0
/**
 * Accents on accents and shader backgrounds (docs/spec/stylepick.md 5.8.5): what keeps a
 * stacked accent visible and a shader's colours in step with the fill it is drawn over.
 */
import {
  firstColour,
  placedElements,
  type CanvasElement,
  type ElementAnimation,
  type Page,
  type Placed,
  type ShapeElement,
} from '@gladoffice/artboard/model'
import { contrast } from '../core/color'
import type { ColourRole } from '../items/types'
import { fillWith, put } from './deco'
import { alphaHex, backdropElement, parseColour, type Roles } from './scheme'
import type { WriteCtx } from './text'

const hexOf = (c: string) => parseColour(c)?.hex ?? null
const fillOf = (el: CanvasElement) => (el.type === 'shape' ? hexOf(firstColour(el.fill)) : null)

/** Each shape's fill as hex, read before any write. */
export type Before = Map<CanvasElement, string>

export function fillsBefore(page: Page): Before {
  const out: Before = new Map()
  for (const { el } of placedElements(page.elements)) {
    const fill = fillOf(el)
    if (fill) out.set(el, fill)
  }
  return out
}

/** Candidates for an accent that must stand apart from the accents under it, in order. */
const APART: ColourRole[] = ['primary', 'accent', 'accent2', 'surface', 'ground', 'text']
/** WCAG's contrast for graphics */
const GRAPHICS = 3

const overlaps = (a: Placed, b: Placed) =>
  a.x < b.x + b.el.width &&
  b.x < a.x + a.el.width &&
  a.y < b.y + b.el.height &&
  b.y < a.y + a.el.height

/**
 * An accent shape whose backdrop is an accent shape of another colour takes the first role that
 * reaches 3:1 against every accent shape painted before it that it overlaps (as just written),
 * else the one whose least contrast with them is highest; on an accent of its own colour it takes
 * that accent's new colour. Only whether it and its backdrop differ is read from the colours, the
 * rest is geometry, so a round trip through other options comes back to it.
 */
export function standApart(el: ShapeElement, page: Page, before: Before, ctx: WriteCtx): void {
  const was = before.get(el)
  if (!was) return
  const under = backdropElement(el, page)
  const wasUnder =
    under?.type === 'shape' && under.deco === 'accent' ? before.get(under) : undefined
  if (!wasUnder) return
  if (wasUnder === was) {
    // its colour exactly, whatever set each was written in, so the two stay one colour
    // (a gradient: every stop, each keeping its alpha, as a glow in that colour)
    const now = fillOf(under!)
    if (!now) return
    const at = (c: string) => {
      const alpha = parseColour(c)?.alpha ?? 1
      return alpha < 1 ? now + alphaHex(alpha) : now
    }
    const fill =
      typeof el.fill === 'string'
        ? at(el.fill)
        : { ...el.fill, stops: el.fill.stops.map((st) => ({ ...st, color: at(st.color) })) }
    put(el, { fill }, ctx)
    return
  }
  const all = placedElements(page.elements)
  const self = all.find((p) => p.el === el)!
  /** the new colours of the accent shapes painted before it that it overlaps */
  const keep: string[] = []
  for (const p of all) {
    if (p.el === el) break
    const now = fillOf(p.el)
    if (p.el.deco !== 'accent' || !now || p.el.hidden || p.el.opacity === 0) continue
    if (overlaps(p, self)) keep.push(now)
  }
  const least = (r: ColourRole) => Math.min(...keep.map((now) => contrast(ctx.roles[r], now)))
  const role =
    APART.find((r) => least(r) >= GRAPHICS) ??
    APART.reduce((best, r) => (least(r) > least(best) ? r : best))
  if (role !== 'primary') fillWith(el, role, ctx)
}

const shaderOf = (el: CanvasElement): ElementAnimation | undefined =>
  el.animations?.find((a) => a.effect === 'shader-bg' && typeof a.params?.colors === 'string')

/** The role a deco writes its fill with, and the pair a shader's other colours take. */
const PAIRED: Partial<Record<string, ColourRole>> = { ground: 'surface', card: 'ground' }

/**
 * A shader background is part of its shape's fill: the colour that was the fill becomes the
 * new fill, every other colour the fill's pair (a ground's surface, a card's ground), which the
 * text on it reads on too; on any other shape every colour is the new fill. Unparsable entries
 * stay. Called after the shape is written; the new colours, or null when nothing changed.
 */
export function writeShader(
  el: CanvasElement,
  was: string | undefined,
  roles: Roles,
): string | null {
  const shader = shaderOf(el)
  const now = fillOf(el)
  if (!shader || !now) return null
  const pair = el.deco && PAIRED[el.deco] ? roles[PAIRED[el.deco]!] : now
  const colors = String(shader.params!.colors)
    .split(',')
    .map((c) => {
      const hex = hexOf(c.trim())
      return !hex ? c.trim() : hex === was ? now : pair
    })
    .join(',')
  if (colors === shader.params!.colors) return null
  shader.params = { ...shader.params, colors }
  return colors
}

/** Writes the shader colours `colours` (by element id) into every element of `pages` that has its loop. */
export function paintShaders(pages: Page[], colours: Map<string, string>): void {
  if (!colours.size) return
  for (const page of pages)
    for (const { el } of placedElements(page.elements)) {
      const next = colours.get(`${page.id}\u0000${el.id}`)
      const shader = next ? shaderOf(el) : undefined
      if (shader) shader.params = { ...shader.params, colors: next! }
    }
}

/** The key `paintShaders` reads a shape's new colours under. */
export const shaderKey = (page: Page, el: CanvasElement) => `${page.id}\u0000${el.id}`
