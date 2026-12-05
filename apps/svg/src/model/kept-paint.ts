// SPDX-License-Identifier: Apache-2.0
// Paints the model cannot hold (a pattern, an unmapped gradient, `context-stroke`,
// `currentColor`), kept verbatim in a layer's `attrs` with the layer's own stroke parts
// (docs/spec/svg-editor.md, Kept paints).
import { formatSvgNumber } from './geometry'
import type { SceneNode, Stroke } from './types'

/** `attrs.fill` or `attrs.stroke` of a layer that inherits a kept paint; never exported. */
export const INHERITED_PAINT = 'inherit'

interface StrokePart {
  /** The property's initial value, as written. */
  initial: string
  /** The model stroke's value, as written. */
  write: (stroke: Stroke) => string
}

/**
 * The stroke's parts as the export writes them. A kept stroke paint keeps the layer's own
 * parts verbatim in `attrs` beside it.
 */
export const STROKE_PARTS: Record<string, StrokePart> = {
  'stroke-width': { initial: '1', write: (stroke) => formatSvgNumber(stroke.width) },
  'stroke-linecap': { initial: 'butt', write: (stroke) => stroke.cap },
  'stroke-linejoin': { initial: 'miter', write: (stroke) => stroke.join },
  'stroke-dasharray': {
    initial: 'none',
    write: (stroke) =>
      stroke.dash.length > 0 ? stroke.dash.map(formatSvgNumber).join(' ') : 'none',
  },
  'stroke-dashoffset': { initial: '0', write: (stroke) => formatSvgNumber(stroke.dashOffset) },
}

/**
 * A `none` paint yields to the original value the importer could not map, so an
 * unmappable `fill="url(#turned)"` (a gradientTransform) survives the round-trip. Editing the paint drops
 * the preserved value (see `SetNodePropsCommand`), and the canvas follows the same
 * rule so what is rendered and what is exported agree. A kept stroke writes its parts
 * from `attrs` too, never from the model.
 */
export function keepsPreservedPaint(node: SceneNode, target: 'fill' | 'stroke'): boolean {
  const paint = target === 'fill' ? node.fill : (node.stroke?.paint ?? { kind: 'none' as const })
  return paint.kind === 'none' && node.attrs?.[target] !== undefined
}

/**
 * The kept attributes after the layer's stroke becomes `stroke`. A new paint (or no
 * stroke) takes over: the kept paint and parts go. Otherwise each part that changed is
 * written beside the kept paint and the others stay as they were.
 */
export function attrsAfterStrokeEdit(
  node: SceneNode,
  attrs: Record<string, string>,
  stroke: Stroke | null,
): Record<string, string> {
  const next = { ...attrs }
  const current = node.stroke
  if (
    !keepsPreservedPaint(node, 'stroke') ||
    stroke === null ||
    current === null ||
    stroke.paint.kind !== 'none'
  ) {
    delete next.stroke
    for (const name of Object.keys(STROKE_PARTS)) delete next[name]
    return next
  }
  for (const [name, { write }] of Object.entries(STROKE_PARTS)) {
    const value = write(stroke)
    if (value !== write(current)) next[name] = value
  }
  return next
}
