// SPDX-License-Identifier: Apache-2.0
// Paints the model cannot hold (a pattern, an unmapped gradient, `context-stroke`,
// `currentColor`), kept as written in a layer's `attrs`, with the layer's own stroke parts
// beside a kept stroke paint (docs/spec/svg-editor.md, Kept paints).
import { formatSvgNumber } from './geometry'
import type { Paint, SceneNode, Stroke } from './types'

/** The stroke parts, each as the model's stroke writes it. */
export const STROKE_PARTS: Record<string, (stroke: Stroke) => string> = {
  'stroke-width': (stroke) => formatSvgNumber(stroke.width),
  'stroke-linecap': (stroke) => stroke.cap,
  'stroke-linejoin': (stroke) => stroke.join,
  'stroke-dasharray': (stroke) =>
    stroke.dash.length > 0 ? stroke.dash.map(formatSvgNumber).join(' ') : 'none',
  'stroke-dashoffset': (stroke) => formatSvgNumber(stroke.dashOffset),
}

/**
 * A `none` paint yields to the original value the importer could not map, so an
 * unmappable `fill="url(#turned)"` (a gradientTransform) survives the round-trip. Editing the paint drops
 * the preserved value (see `SetNodePropsCommand`), and the canvas follows the same
 * rule so what is rendered and what is exported agree. A kept stroke paint writes its
 * parts from `attrs` too, never from the model.
 */
export function keepsPreservedPaint(node: SceneNode, target: 'fill' | 'stroke'): boolean {
  const paint = target === 'fill' ? node.fill : (node.stroke?.paint ?? { kind: 'none' as const })
  return paint.kind === 'none' && node.attrs?.[target] !== undefined
}

const IMPORTANT = /\s*!important\s*$/i

/** The kept inline `style`'s declarations, as written. */
function declarations(style: string | undefined): Array<[string, string]> {
  return (style ?? '')
    .split(';')
    .filter((declaration) => declaration.includes(':'))
    .map((declaration) => {
      const separator = declaration.indexOf(':')
      return [
        declaration.slice(0, separator).trim().toLowerCase(),
        declaration.slice(separator + 1),
      ]
    })
}

/** The stroke parts the kept inline `style` declares, as attributes (for the canvas). */
export function keptStyleParts(node: SceneNode): Record<string, string> {
  return Object.fromEntries(
    declarations(node.attrs?.style)
      .filter(([property]) => property in STROKE_PARTS)
      .map(([property, value]) => [property, value.replace(IMPORTANT, '').trim()]),
  )
}

/**
 * Writes a kept stroke part where it was (changes `attrs`): in the kept inline `style`
 * when declared there (its `!important` kept), else as an attribute; undefined removes it.
 */
function setKeptPart(attrs: Record<string, string>, name: string, value: string | undefined) {
  const style = declarations(attrs.style)
  if (!style.some(([property]) => property === name)) {
    if (value === undefined) delete attrs[name]
    else attrs[name] = value
    return
  }
  const next = style.flatMap(([property, current]) => {
    if (property !== name) return [`${property}:${current}`]
    if (value === undefined) return []
    return [`${name}:${value}${IMPORTANT.exec(current)?.[0] ?? ''}`]
  })
  if (next.length > 0) attrs.style = next.join(';')
  else delete attrs.style
}

/**
 * The kept attributes after the layer's stroke becomes `stroke`, null when they stay. A new
 * paint or no stroke drops the kept paint and parts (the model's stroke takes over); beside
 * a kept paint, each part the edit changes is written in place, the others stay as written.
 */
export function attrsAfterStrokeEdit(
  node: SceneNode,
  attrs: Record<string, string>,
  stroke: Stroke | null,
): Record<string, string> | null {
  if (attrs.stroke === undefined) return null
  const next = { ...attrs }
  const current = node.stroke
  if (!keepsPreservedPaint(node, 'stroke') || !current || !stroke || stroke.paint.kind !== 'none') {
    delete next.stroke
    for (const name of Object.keys(STROKE_PARTS)) setKeptPart(next, name, undefined)
    return next
  }
  const changed = Object.entries(STROKE_PARTS).filter(
    ([, write]) => write(stroke) !== write(current),
  )
  if (changed.length === 0) return null
  for (const [name, write] of changed) setKeptPart(next, name, write(stroke))
  return next
}

/** The stroke with `paint`; None for a kept stroke paint removes the stroke. */
export function strokeWithPaint(node: SceneNode, stroke: Stroke, paint: Paint): Stroke | null {
  return paint.kind === 'none' && keepsPreservedPaint(node, 'stroke') ? null : { ...stroke, paint }
}
