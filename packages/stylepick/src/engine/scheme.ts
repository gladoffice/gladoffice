// SPDX-License-Identifier: Apache-2.0
/** The page's colour set, role paint and backdrops (docs/spec/stylepick.md 5.8.2, 5.8.3). */
import type {
  ArtboardDocument,
  CanvasElement,
  Fill,
  Page,
  PatternFill,
} from '@gladoffice/artboard/model'
import { contrast, luminance } from '../core/color'
import type { ColourValues } from '../items/colour'
import { COLOUR_ROLES, type ColourRole } from '../items/types'

export type Roles = Record<ColourRole, string>
export type SetName = 'light' | 'dark'

/** A CSS colour as `#rrggbb` and its alpha (0–1), or null for anything else. */
export function parseColour(s: string): { hex: string; alpha: number } | null {
  const v = s.trim().toLowerCase()
  let m = /^#([0-9a-f]{3,4})$/.exec(v)
  if (m) {
    const d = [...m[1]!].map((c) => c + c)
    return { hex: `#${d.slice(0, 3).join('')}`, alpha: d[3] ? parseInt(d[3], 16) / 255 : 1 }
  }
  m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(v)
  if (m) return { hex: `#${m[1]}`, alpha: m[2] ? parseInt(m[2], 16) / 255 : 1 }
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)$/.exec(v)
  if (m) {
    const byte = (n: string) =>
      Math.round(Math.min(255, Number(n)))
        .toString(16)
        .padStart(2, '0')
    const a = m[4] ? (m[4].endsWith('%') ? parseFloat(m[4]) / 100 : Number(m[4])) : 1
    return { hex: `#${byte(m[1]!)}${byte(m[2]!)}${byte(m[3]!)}`, alpha: Math.min(1, a) }
  }
  return null
}

const firstColour = (fill: Fill) => (typeof fill === 'string' ? fill : (fill.stops[0]?.color ?? ''))

/** 5.8.3: the bottom-most top-level ground shape covering ≥ 97 % of the page, else the background. */
/** The element covers at least 97 % of the page. */
export function coversPage(el: CanvasElement, page: Page, doc: ArtboardDocument): boolean {
  const w = doc.width
  const h = page.height ?? doc.height
  const ix = Math.max(0, Math.min(w, el.x + el.width) - Math.max(0, el.x))
  const iy = Math.max(0, Math.min(h, el.y + el.height) - Math.max(0, el.y))
  return ix * iy >= 0.97 * w * h
}

export function pageGround(page: Page, doc: ArtboardDocument): string {
  const covers = (el: CanvasElement) => coversPage(el, page, doc)
  // a translucent scrim (alpha < 0.5) shows the background through it
  const solid = (el: CanvasElement) =>
    el.type === 'shape' &&
    (typeof el.fill !== 'string' || (parseColour(el.fill)?.alpha ?? 1) >= 0.5)
  const ground = page.elements.find((el) => el.deco === 'ground' && solid(el) && covers(el))
  const colour = firstColour(ground?.type === 'shape' ? ground.fill : page.background)
  return parseColour(colour)?.hex ?? colour
}

/**
 * Rule 1 of 5.8.3: the set whose `role` colour this is, in the previous option, then in the new
 * one (a page restyled alone already carries the new colours); null when neither matches.
 */
function setOfColour(
  hex: string,
  role: ColourRole,
  colour: ColourValues,
  previous?: ColourValues,
): SetName | null {
  for (const option of previous ? [previous, colour] : [colour])
    for (const set of ['light', 'dark'] as const)
      if (hex === option[set][role].toLowerCase()) return set
  return null
}

/** 5.8.3: a ground or panel colour's set by rule 1, else dark below luminance 0.179. */
export function pickSet(
  ground: string,
  colour: ColourValues,
  previous?: ColourValues,
  role: ColourRole = 'ground',
): SetName {
  const hex = parseColour(ground)?.hex
  if (!hex) return 'light'
  return setOfColour(hex, role, colour, previous) ?? (luminance(hex) < 0.179 ? 'dark' : 'light')
}

/** The set whose text a text colour stands for: rule 1, else light text → the dark set. */
export function textSet(
  colourText: string,
  colour: ColourValues,
  previous?: ColourValues,
): SetName {
  const hex = parseColour(colourText)?.hex
  if (!hex) return 'light'
  return setOfColour(hex, 'text', colour, previous) ?? (luminance(hex) >= 0.179 ? 'dark' : 'light')
}

export function rolesOf(colour: ColourValues, set: SetName): Roles {
  return Object.fromEntries(COLOUR_ROLES.map((r) => [r, colour[set][r].toLowerCase()])) as Roles
}

/** The role's colour, keeping the alpha of the value it replaces when below 1. */
export function paint(roles: Roles, role: ColourRole, replaced?: string): string {
  if (replaced === 'transparent' || replaced === 'none') return replaced
  const alpha = replaced ? (parseColour(replaced)?.alpha ?? 1) : 1
  return alpha < 1 ? roles[role] + alphaHex(alpha) : roles[role]
}

export const alphaHex = (alpha: number) =>
  Math.round(Math.min(1, Math.max(0, alpha)) * 255)
    .toString(16)
    .padStart(2, '0')

/** A gradient's odd stops take the role's pair. */
const PAIR: Record<ColourRole, ColourRole> = {
  ground: 'surface',
  surface: 'ground',
  primary: 'accent',
  accent: 'primary',
  text: 'muted',
  muted: 'text',
  accent2: 'primary',
  line: 'muted',
}

export function paintFill(roles: Roles, role: ColourRole, fill: Fill | undefined): Fill {
  if (fill === undefined || typeof fill === 'string') return paint(roles, role, fill)
  return {
    ...fill,
    stops: fill.stops.map((s, i) => ({
      ...s,
      color: paint(roles, i % 2 ? PAIR[role] : role, s.color),
    })),
  }
}

export function paintPattern(roles: Roles, role: ColourRole, p: PatternFill): PatternFill {
  return { ...p, fg: paint(roles, role, p.fg), bg: paint(roles, 'ground', p.bg) }
}

/** Ground or text, whichever contrasts more with `against` (primary). */
export function onAccent(roles: Roles, against = roles.primary): string {
  return contrast(roles.ground, against) >= contrast(roles.text, against)
    ? roles.ground
    : roles.text
}

/**
 * On-accent for `target` on its accent backdrop: measured on the colour that accent was written
 * with, which is primary unless it stands apart from an accent under it (5.8.5).
 */
export function onAccentOf(target: CanvasElement, page: Page, roles: Roles): string {
  const under = backdropElement(target, page)
  const hex =
    under?.type === 'shape' && under.fill ? parseColour(firstColour(under.fill))?.hex : undefined
  return onAccent(roles, hex ?? roles.primary)
}

interface Placed {
  el: CanvasElement
  x: number
  y: number
  ancestors: CanvasElement[]
}
function placed(
  elements: CanvasElement[],
  dx = 0,
  dy = 0,
  ancestors: CanvasElement[] = [],
): Placed[] {
  return elements.flatMap((el) => [
    { el, x: el.x + dx, y: el.y + dy, ancestors },
    ...(el.type === 'group' ? placed(el.children, el.x + dx, el.y + dy, [...ancestors, el]) : []),
  ])
}

/**
 * 5.8.2: the topmost visible element painted before `target` that contains its centre (absolute
 * boxes, rotation ignored), when that element is a picture or an accent.
 */
export function backdropOf(target: CanvasElement, page: Page): 'picture' | 'accent' | null {
  const el = backdropElement(target, page)
  if (el?.role === 'picture') return 'picture'
  if (el?.deco === 'accent') return 'accent'
  return null
}

/** The share (0–1) of `target`'s box that lies outside `under`'s (absolute boxes, rotation ignored). */
export function shareOutside(target: CanvasElement, under: CanvasElement, page: Page): number {
  const all = placed(page.elements)
  const a = all.find((p) => p.el === target)
  const b = all.find((p) => p.el === under)
  const area = target.width * target.height
  if (!a || !b || area <= 0) return 0
  const ix = Math.max(0, Math.min(a.x + target.width, b.x + under.width) - Math.max(a.x, b.x))
  const iy = Math.max(0, Math.min(a.y + target.height, b.y + under.height) - Math.max(a.y, b.y))
  return 1 - (ix * iy) / area
}

/** The topmost visible element painted before `target` that contains its centre, if any. */
export function backdropElement(target: CanvasElement, page: Page): CanvasElement | null {
  const all = placed(page.elements)
  const at = all.findIndex((p) => p.el === target)
  if (at < 0) return null
  const self = all[at]!
  const cx = self.x + target.width / 2
  const cy = self.y + target.height / 2
  for (let i = at - 1; i >= 0; i--) {
    const { el, x, y } = all[i]!
    if (self.ancestors.includes(el) || el.hidden || el.opacity === 0) continue
    if (el.type === 'group' && el.role !== 'picture' && el.deco !== 'accent' && el.deco !== 'card')
      continue
    // what a style adds, hides or swaps is never a backdrop (the round trip reads only roles,
    // decos and geometry)
    if (el.deco === 'ornament' || el.deco === 'texture' || el.deco === 'drawing') continue
    if (cx < x || cx > x + el.width || cy < y || cy > y + el.height) continue
    return el
  }
  return null
}
