// SPDX-License-Identifier: Apache-2.0
// Which drawing strokes the video compositor strokes itself, and what it strokes (docs/spec/
// editors/design-animation.md, Video and animated GIF export › Strokes drawn on natively):
// a plain shape's outline or its pieces, with the paint ShapeBody gives them. Pure: the
// model and the compiled step (stroke-draw.ts paints it).
import type { CanvasElement, ShapeElement } from '../../types'
import type { Step, StepPart } from '../../animation/timeline'
import { shapeGeometry } from '../../data/shapes'
import { effectsOf } from '../../animation/effects'
import { groundFillOf, hasParts } from '../../animation/parts'
import { compoundBands, strokeLinecap, strokeLinejoin } from '../../utils/outline'
import { scalePath, splitSubpaths } from '../../utils/pathCommands'
import type { VectorShape } from './scene'

const NONE = /^(transparent|none)$/i

/**
 * A shape ShapeBody draws as one outline with a plain colour fill (or none) and a plain
 * colour stroke (or none), nothing else inside or around it: no drawn line kind, compound
 * line, gradient outline, preset line of its own, shaded parts, bevel, picture, pattern
 * or shader fill, shadow, glow, soft edge or reflection, no effect that draws parts in it
 * (Route draw's follower is a layer of its own) and not a button's hover-fill ground.
 */
export function vectorShape(
  el: CanvasElement,
  siblings: readonly CanvasElement[],
): el is ShapeElement {
  if (el.type !== 'shape') return false
  if (typeof el.fill !== 'string' || (el.stroke !== undefined && typeof el.stroke !== 'string'))
    return false
  if (
    el.strokeKind ||
    compoundBands(el.strokeCompound).length ||
    el.strokeGradient ||
    el.fillImage ||
    el.fillPattern ||
    el.bevel ||
    el.shadow ||
    el.glow ||
    el.softEdge ||
    el.reflection
  )
    return false
  const effects = effectsOf(el)
  if (effects.some((a) => a.effect === 'shader-bg')) return false
  if (hasParts({ animations: effects.filter((a) => a.effect !== 'route-draw') })) return false
  if (groundFillOf(el, siblings)) return false
  const geometry = shapeGeometry(el)
  return geometry.line === undefined && !geometry.shades?.length
}

const fields = (p: StepPart) => p.kf.flatMap((f) => Object.keys(f).filter((k) => k !== 'o'))

/**
 * A step's parts the compositor strokes: `stroke` and `piece-k` drawing (`draw` only, with
 * their length), `fill` fading (`fill` only)
 */
export function vectorParts(s: Step): StepPart[] {
  return (s.parts ?? []).filter((p) =>
    p.part === 'fill'
      ? fields(p).every((k) => k === 'fill')
      : (p.part === 'stroke' || /^piece-\d+$/.test(p.part)) &&
        !!p.len &&
        fields(p).every((k) => k === 'draw'),
  )
}

/** what the compositor strokes of plain shape `el` (vectorShape) for step `s` */
export function vectorOf(el: ShapeElement, s: Step): VectorShape {
  const geometry = shapeGeometry(el)
  // the outline in px, as the timeline measures it (parts.ts strokeRoute)
  const d = scalePath(geometry.d, el.width / 100, el.height / 100)
  const pieces = splitSubpaths(d)
  const strokes = vectorParts(s).flatMap((p) => {
    if (p.part === 'fill') return []
    const k = p.part === 'stroke' ? -1 : Number(p.part.slice(6))
    const path = k < 0 ? d : pieces[k]
    return path ? [{ part: p.part, d: path, len: p.len! }] : []
  })
  const out: VectorShape = {
    id: el.id,
    w: el.width,
    h: el.height,
    d,
    strokes,
    width: el.strokeWidth,
    cap: strokeLinecap(el),
    join: strokeLinejoin(el),
    alpha: el.opacity ?? 1,
  }
  if (el.flipH) out.flipH = true
  if (el.flipV) out.flipV = true
  if (!NONE.test(el.fill as string)) out.fill = el.fill as string
  if (geometry.fillRule) out.fillRule = geometry.fillRule
  const stroke = el.stroke ?? '#000'
  if (el.strokeWidth > 0 && !NONE.test(stroke)) out.stroke = stroke
  return out
}
