// SPDX-License-Identifier: Apache-2.0
// Which drawing strokes the video compositor strokes itself, and what it strokes (docs/spec/
// editors/design-animation.md, Video and animated GIF export › Strokes drawn on natively):
// a plain shape's outline or its pieces, or a plain line, with the paint ShapeBody and
// LineBody give them. Pure: the model and the compiled step (stroke-draw.ts paints it).
import type { CanvasElement, Effects, LineElement, ShapeElement } from '../../types'
import type { Step, StepPart } from '../../animation/timeline'
import { shapeGeometry } from '../../data/shapes'
import { effectsOf } from '../../animation/effects'
import { groundFillOf, hasParts, strokeRoute } from '../../animation/parts'
import { pathLength } from '../../animation/effects/path'
import {
  compoundBands,
  dashedDraw,
  strokeDash,
  strokeLinecap,
  strokeLinejoin,
} from '../../utils/outline'
import { scalePath, splitSubpaths } from '../../utils/pathCommands'
import { parseColor } from '../../utils/color'
import { strokeFadeOf } from '../../utils/stroke-fade'
import type { VectorShape } from './scene'

const NONE = /^(transparent|none)$/i

/** an element the compositor can stroke */
export type VectorElement = ShapeElement | LineElement

/** a look around the element the compositor does not draw (a glow it does: stroke-draw.ts) */
const decorated = (el: Effects & { shadow?: unknown }) =>
  !!(el.shadow || el.softEdge || el.reflection)

/**
 * A line LineBody draws as one plain segment: a straight connector or a plain line at
 * least its stroke width + 2 px high (drawn unstretched), a solid colour, a plain solid
 * stroke (no dash style, compound or drawn kind) and no end caps.
 */
function plainLine(el: LineElement): boolean {
  if (el.connector ? el.connector.kind !== 'straight' : el.height < el.strokeWidth + 2) return false
  return (
    typeof el.stroke === 'string' &&
    el.strokeStyle === 'solid' &&
    !el.strokeDash &&
    !compoundBands(el.strokeCompound).length &&
    !el.strokeKind &&
    el.startCap === 'none' &&
    el.endCap === 'none' &&
    !decorated(el as Effects)
  )
}

/**
 * A shape ShapeBody draws as one outline with a plain colour fill (or none) and a plain
 * colour stroke (or none), nothing else inside or around it: no drawn line kind, compound
 * line, gradient outline, preset line of several pieces of its own (an arc's one-piece
 * line is stroked, its outline filled), shaded parts, bevel, picture, pattern or shader
 * fill, shadow, soft edge or reflection (a glow is drawn), no effect that draws parts in it (Route
 * draw's follower is a layer of its own) and not a button's hover-fill ground; or a
 * plain line (`plainLine`).
 */
export function vectorShape(
  el: CanvasElement,
  siblings: readonly CanvasElement[],
): el is VectorElement {
  if (el.type !== 'shape' && el.type !== 'line') return false
  const effects = effectsOf(el)
  if (effects.some((a) => a.effect === 'shader-bg')) return false
  if (hasParts({ animations: effects.filter((a) => a.effect !== 'route-draw') })) return false
  if (el.type === 'line') return plainLine(el)
  if (typeof el.fill !== 'string' || (el.stroke !== undefined && typeof el.stroke !== 'string'))
    return false
  if (
    el.strokeKind ||
    compoundBands(el.strokeCompound).length ||
    el.strokeGradient ||
    el.fillImage ||
    el.fillPattern ||
    el.fillSketch ||
    el.bevel ||
    decorated(el)
  )
    return false
  if (groundFillOf(el, siblings)) return false
  const geometry = shapeGeometry(el)
  if (geometry.shades?.length) return false
  return geometry.line === undefined || splitSubpaths(geometry.line).length === 1
}

const fields = (p: StepPart) => p.kf.flatMap((f) => Object.keys(f).filter((k) => k !== 'o'))

/**
 * A step's parts the compositor strokes: `stroke` and `piece-k` drawing (`draw`, `drawFrom`,
 * with their length), `fill` fading (`fill` only)
 */
export function vectorParts(s: Step): StepPart[] {
  return (s.parts ?? []).filter((p) =>
    p.part === 'fill'
      ? fields(p).every((k) => k === 'fill')
      : (p.part === 'stroke' || /^piece-\d+$/.test(p.part)) &&
        !!p.len &&
        fields(p).every((k) => k === 'draw' || k === 'drawFrom'),
  )
}

/** whether a colour can be seen: a shape without one has no picture to be painted over */
const seen = (c: string | undefined) => c === undefined || (parseColor(c)?.a ?? 1) > 0

/** whether the compositor can paint a plain shape or line, of these colours at rest (tint.ts) */
export const recolours = (p: NonNullable<Step['paint']>) => seen(p.fill) && seen(p.stroke)

/**
 * what the compositor strokes of plain shape or line `el` (vectorShape) for drawing step
 * `s`; without one, its whole outline
 */
export function vectorOf(el: VectorElement, s?: Step): VectorShape {
  // the stroked path in px, as the timeline measures it (parts.ts strokeRoute)
  const route = strokeRoute(el) ?? ''
  const geometry = el.type === 'shape' ? shapeGeometry(el) : undefined
  const d = geometry ? scalePath(geometry.d, el.width / 100, el.height / 100) : route
  const pieces = splitSubpaths(route)
  const strokes = s
    ? vectorParts(s).flatMap((p) => {
        if (p.part === 'fill') return []
        const k = p.part === 'stroke' ? -1 : Number(p.part.slice(6))
        const path = k < 0 ? route : pieces[k]
        return path ? [{ part: p.part, d: path, len: p.len! }] : []
      })
    : [{ part: 'stroke', d: route, len: 0 }]
  const line = el.type === 'line'
  const out: VectorShape = {
    id: el.id,
    w: el.width,
    h: el.height,
    d,
    strokes,
    width: el.strokeWidth,
    // LineBody: butt ends, a connector's joins round
    cap: line ? 'butt' : strokeLinecap(el),
    join: line ? 'round' : strokeLinejoin(el),
    alpha: el.opacity ?? 1,
  }
  if (el.type === 'shape') {
    if (el.flipH) out.flipH = true
    if (el.flipV) out.flipV = true
    if (!NONE.test(el.fill as string)) out.fill = el.fill as string
    if (geometry!.fillRule) out.fillRule = geometry!.fillRule
    const fade = strokeFadeOf(el)
    if (fade) out.fade = { d: route, len: pathLength(route), share: fade }
    if (dashedDraw(el)) out.dash = { d: route, pattern: strokeDash(el)!.split(' ').map(Number) }
  }
  const stroke = el.stroke ?? '#000'
  if (el.strokeWidth > 0 && !NONE.test(stroke)) out.stroke = stroke
  if (el.glow) out.glow = { color: el.glow.color, size: el.glow.size }
  return out
}
