// SPDX-License-Identifier: Apache-2.0
/** Decoration write map: grounds, accents, cards and strokes (docs/spec/stylepick.md 5.8.5). */
import {
  DRAWN_FOOTPRINT,
  type CanvasElement,
  type DecoKind,
  type LineElement,
  type Page,
  type ShapeElement,
} from '@gladoffice/artboard/model'
import { PLATE_SHAPES } from '@gladoffice/artboard/export/glad-names'
import type { ColourRole, LineValues, ShadowValue } from '../items/types'
import { alphaHex, paint, paintFill, paintPattern, parseColour, type Roles } from './scheme'
import type { WriteCtx } from './text'

type StrokeDeco = 'divider' | 'border' | 'ornament-line' | 'connector'
const WIDTH_KEY = {
  divider: 'divider',
  border: 'border',
  'ornament-line': 'ornamentLine',
  connector: 'connector',
} as const
const CAP = { butt: 'flat', round: 'round', square: 'square' } as const

type Stroked = ShapeElement | LineElement
type Writable = Record<string, unknown>

/** Writes `values` into `el` (absent values delete), skipping hand-set properties. */
export function put(el: CanvasElement, values: Writable, ctx: WriteCtx): void {
  const target = el as unknown as Writable
  for (const [k, v] of Object.entries(values)) {
    if (ctx.skip(el, k)) continue
    if (v === undefined) delete target[k]
    else target[k] = v
  }
}

/** The role's hex at an item's alpha. */
const atAlpha = (roles: Roles, role: ColourRole, alpha = 1) =>
  alpha < 1 ? roles[role] + alphaHex(alpha) : roles[role]

/** The written width of a stroke: a drawn kind's band narrowed by its footprint, never below 1.6. */
const drawnWidth = (width: number, kind: LineValues['strokeKind']) =>
  kind ? Math.max(1.6, width / DRAWN_FOOTPRINT[kind]) : width

/** Stroke set S(k): the lines option on a stroke of kind `k`. */
export function strokeSet(
  kind: StrokeDeco,
  L: LineValues,
  roles: Roles,
  lineScale: number,
  colour: ColourRole = L.role,
  replaced?: string,
): Writable {
  return {
    stroke: paint(roles, colour, replaced),
    strokeWidth: drawnWidth(L.width[WIDTH_KEY[kind]] * lineScale, L.strokeKind),
    strokeStyle: L.strokeStyle,
    strokeCompound: L.strokeCompound,
    strokeKind: L.strokeKind,
    strokeParams: L.strokeParams && { ...L.strokeParams },
    strokeGradient: undefined,
  }
}

/** Fill with a role: solid or gradient fill, and a pattern's colours when there is one. */
export function fillWith(el: ShapeElement, role: ColourRole, ctx: WriteCtx): void {
  put(el, { fill: paintFill(ctx.roles, role, el.fill) }, ctx)
  if (el.fillPattern) put(el, { fillPattern: paintPattern(ctx.roles, role, el.fillPattern) }, ctx)
}

const invisible = (fill: ShapeElement['fill']) =>
  typeof fill === 'string' &&
  (fill === 'transparent' || fill === 'none' || parseColour(fill)?.alpha === 0)

function stroke(el: Stroked, kind: StrokeDeco, ctx: WriteCtx, colour?: ColourRole): void {
  const L = ctx.style.values.lines
  put(el, strokeSet(kind, L, ctx.roles, ctx.lineScale, colour, el.stroke), ctx)
  if (el.type === 'shape') put(el, { strokeCap: CAP[L.caps] }, ctx)
}

export const shadowOf = (roles: Roles, s: ShadowValue | undefined) =>
  s && {
    x: s.x,
    y: s.y,
    blur: s.blur,
    color: atAlpha(roles, s.role, s.alpha),
    ...(s.inner ? { inner: true } : {}),
  }
export const glowOf = (roles: Roles, g: { role: ColourRole; size: number } | undefined) =>
  g && { color: roles[g.role], size: g.size }

/**
 * A rectangle's corners: `radius` (a fraction of the shorter side) as a rounded rectangle, 0
 * square. Corners the user set by hand (`adjust` in `custom`) stay, shape and all: a new shape
 * id would hide them.
 */
function writeCorners(el: ShapeElement, radius: number, ctx: WriteCtx): void {
  if (ctx.skip(el, 'adjust')) return
  put(
    el,
    radius > 0
      ? { shapeId: 'rounded-rect', adjust: { adj: Math.min(50000, Math.round(radius * 100000)) } }
      : { shapeId: 'rect', adjust: undefined },
    ctx,
  )
}

const PLATE_DECOS = new Set(['ground', 'accent', 'card'])
const isPlateShape = (id: string) => (PLATE_SHAPES as readonly string[]).includes(id)
/** a control is at most this many times as tall as its label's box, */
const CONTROL_HEIGHT = 4
/** and at most this many px: a taller bar or panel with one cta is no button (5.8.5) */
const CONTROL_MAX = 96
const isIcon = (el: CanvasElement) => el.type === 'image' && el.generated?.kind === 'icon'

/**
 * Whether `group` is a button or a badge (5.8.5, Button and badge plates): its one text is a
 * `cta` (button) or a `tag` (badge), everything else in it is a shape or an icon, and it is
 * control-sized, at most four times as tall as that text's box and at most 96 px. A card
 * holding a cta link is no button.
 */
export function plateKind(group: CanvasElement): 'button' | 'badge' | null {
  if (group.type !== 'group') return null
  const texts = group.children.filter((c) => c.type === 'text')
  const label = texts.length === 1 ? texts[0]! : null
  const kind = label?.role === 'cta' ? 'button' : label?.role === 'tag' ? 'badge' : null
  if (!kind || !label || group.height > Math.min(CONTROL_MAX, CONTROL_HEIGHT * label.height))
    return null
  return group.children.every((c) => c === label || c.type === 'shape' || isIcon(c)) ? kind : null
}

/** the part of the group's box (children are placed relative to it) a child covers, px² */
const covered = (c: CanvasElement, group: CanvasElement) =>
  Math.max(0, Math.min(c.x + c.width, group.width) - Math.max(c.x, 0)) *
  Math.max(0, Math.min(c.y + c.height, group.height) - Math.max(c.y, 0))

/** the plates of a button or badge: ground, accent or card rectangles covering 80 % of it */
function platesOf(group: CanvasElement): ShapeElement[] {
  if (group.type !== 'group' || !plateKind(group)) return []
  return group.children.filter(
    (c): c is ShapeElement =>
      c.type === 'shape' &&
      PLATE_DECOS.has(c.deco ?? '') &&
      isPlateShape(c.shapeId) &&
      Object.keys(c.adjust ?? {}).every((k) => k === 'adj') &&
      covered(c, group) >= 0.8 * group.width * group.height,
  )
}

/**
 * Before any write: each plate remembers the template's corners (`plateCorners`), once; later
 * styles never overwrite them (5.8.5).
 */
export function keepPlateCorners(group: CanvasElement, ctx: WriteCtx): void {
  for (const p of platesOf(group))
    if (!p.plateCorners) {
      // as drawn: the renderer and the .glad reader take `adj` up to 50000 (the pill)
      const raw = p.adjust?.adj
      const adj = raw === undefined ? undefined : Math.max(0, Math.min(50000, raw))
      const shapeId = p.shapeId as NonNullable<ShapeElement['plateCorners']>['shapeId']
      put(p, { plateCorners: adj === undefined ? { shapeId } : { shapeId, adj } }, ctx)
    }
}

/**
 * After the deco writes: a plate takes the shape item's `radii[kind]`, or without one the
 * template's corners it remembers, so the result never depends on an earlier style (5.8.12).
 */
export function writePlates(group: CanvasElement, ctx: WriteCtx): void {
  const kind = plateKind(group)
  const own = kind ? ctx.style.values.shapes.radii?.[kind] : undefined
  for (const p of platesOf(group)) {
    if (own !== undefined) writeCorners(p, own, ctx)
    else if (p.plateCorners && !ctx.skip(p, 'adjust')) {
      const { shapeId, adj } = p.plateCorners
      put(p, { shapeId, adjust: adj === undefined ? undefined : { adj } }, ctx)
    }
  }
}

function card(el: ShapeElement, ctx: WriteCtx): void {
  const { roles, style } = ctx
  const S = style.values.shapes
  const L = style.values.lines
  fillWith(el, 'surface', ctx)
  if (el.shapeId === 'rect' || el.shapeId === 'rounded-rect')
    writeCorners(el, S.radii?.card ?? S.radius, ctx)
  put(el, { shadow: shadowOf(roles, S.shadow), glow: glowOf(roles, S.glow) }, ctx)
  const o = S.outline
  put(
    el,
    o
      ? {
          stroke: atAlpha(roles, o.role, o.alpha),
          strokeWidth: drawnWidth(o.width, L.strokeKind),
          strokeStyle: o.style ?? L.strokeStyle,
          strokeCompound: L.strokeCompound,
          strokeKind: L.strokeKind,
          strokeParams: L.strokeParams && { ...L.strokeParams },
          strokeGradient: undefined,
          strokeCap: CAP[L.caps],
        }
      : {
          stroke: undefined,
          strokeWidth: 0,
          strokeStyle: undefined,
          strokeCompound: undefined,
          strokeKind: undefined,
          strokeParams: undefined,
          strokeGradient: undefined,
          strokeCap: undefined,
        },
    ctx,
  )
}

/** Writes a decoration shape, line or group (each descendant shape and line as `kind`). */
export function writeDeco(el: CanvasElement, kind: DecoKind, ctx: WriteCtx): void {
  if (el.type === 'group') {
    for (const child of el.children) writeDeco(child, kind, ctx)
    return
  }
  if (el.type !== 'shape' && el.type !== 'line') return
  const L = ctx.style.values.lines
  switch (kind) {
    case 'ground':
      if (el.type === 'shape') fillWith(el, 'ground', ctx)
      return
    case 'accent':
      if (el.type === 'shape') {
        fillWith(el, 'primary', ctx)
        // a hand-drawn lines option fills accents by hand (stylepick.md 5.8.5)
        put(el, { fillSketch: L.fillSketch && { style: L.fillSketch } }, ctx)
      } else put(el, { stroke: paint(ctx.roles, 'primary', el.stroke) }, ctx)
      return
    case 'card':
      if (el.type === 'shape') card(el, ctx)
      return
    case 'divider':
      if (el.type === 'shape' && !invisible(el.fill)) fillWith(el, L.role, ctx)
      else stroke(el, 'divider', ctx)
      return
    case 'border':
    case 'ornament-line':
      stroke(el, kind, ctx)
      return
    case 'connector': {
      const colour = L.role === 'line' ? 'muted' : L.role
      if (el.type === 'shape' && !invisible(el.fill)) fillWith(el, colour, ctx)
      else stroke(el, 'connector', ctx, colour)
      return
    }
    default:
      // drawing, ornament and texture are written elsewhere or never
      return
  }
}

/** A styled page's background takes the ground colour, unless the user set it. */
export function writeBackground(page: Page, roles: Roles): void {
  if (page.custom?.includes('background')) return
  page.background = paintFill(roles, 'ground', page.background)
}
