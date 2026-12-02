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

/** A rectangle's corners: `radius` (a fraction of the shorter side) as a rounded rectangle, 0 square. */
function writeCorners(el: ShapeElement, radius: number, ctx: WriteCtx): void {
  put(
    el,
    radius > 0
      ? { shapeId: 'rounded-rect', adjust: { adj: Math.min(50000, Math.round(radius * 100000)) } }
      : { shapeId: 'rect', adjust: undefined },
    ctx,
  )
}

const PLATE_DECOS = new Set(['ground', 'accent', 'card'])
const PLATE_SHAPES = new Set(['rect', 'rounded-rect', 'pill'])

/**
 * A button's or a badge's plate (5.8.5, Button and badge plates): a ground, accent or card
 * rectangle among `group`'s own children covering at least 80 % of its box takes the shape
 * item's `radii[kind]`; without one, a pill, or square corners on a square option (radius 0,
 * no mask). Always written, so the result never depends on an earlier style (5.8.12).
 */
export function writePlates(group: CanvasElement, ctx: WriteCtx): void {
  if (group.type !== 'group') return
  const texts = group.children.filter((c) => c.type === 'text').map((c) => c.role)
  const kind = texts.includes('cta') ? 'button' : texts.includes('tag') ? 'badge' : null
  if (!kind) return
  const S = ctx.style.values.shapes
  const radius = S.radii?.[kind] ?? (S.radius === 0 && S.mask === 'none' ? 0 : 0.5)
  for (const c of group.children)
    if (
      c.type === 'shape' &&
      PLATE_DECOS.has(c.deco ?? '') &&
      PLATE_SHAPES.has(c.shapeId) &&
      c.width * c.height >= 0.8 * group.width * group.height
    )
      writeCorners(c, radius, ctx)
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
      if (el.type === 'shape') fillWith(el, 'primary', ctx)
      else put(el, { stroke: paint(ctx.roles, 'primary', el.stroke) }, ctx)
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
