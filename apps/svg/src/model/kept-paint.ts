// SPDX-License-Identifier: Apache-2.0
// Paints the model cannot hold (a pattern, an unmapped gradient, `context-stroke`,
// `currentColor`), kept as written in a layer's `attrs`, with the layer's own stroke parts
// beside a kept stroke paint (docs/spec/svg-editor.md, Kept paints).
import { formatSvgNumber } from './geometry'
import type { Paint, SceneNode, Stroke } from './types'

/** A stroke part a stroke edit can set. */
export type StrokePart = Exclude<keyof Stroke, 'paint'>

/** Each stroke part's property, and its value as the model's stroke writes it. */
export const STROKE_PARTS: Record<StrokePart, { name: string; write: (stroke: Stroke) => string }> =
  {
    width: { name: 'stroke-width', write: (stroke) => formatSvgNumber(stroke.width) },
    cap: { name: 'stroke-linecap', write: (stroke) => stroke.cap },
    join: { name: 'stroke-linejoin', write: (stroke) => stroke.join },
    dash: {
      name: 'stroke-dasharray',
      write: (stroke) =>
        stroke.dash.length > 0 ? stroke.dash.map(formatSvgNumber).join(' ') : 'none',
    },
    dashOffset: {
      name: 'stroke-dashoffset',
      write: (stroke) => formatSvgNumber(stroke.dashOffset),
    },
  }

export const STROKE_PART_KEYS = Object.keys(STROKE_PARTS) as StrokePart[]
export const STROKE_PART_NAMES = Object.values(STROKE_PARTS).map((part) => part.name)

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

const IMPORTANT = /\s*!\s*important\s*$/i

interface Declaration {
  property: string
  value: string
  /** as written */
  text: string
}

/** The declarations of an inline `style`, in order, duplicates included. */
function declarations(style: string | null | undefined): Declaration[] {
  return (style ?? '').split(';').flatMap((declaration) => {
    const separator = declaration.indexOf(':')
    if (separator < 0) return []
    const property = declaration.slice(0, separator).trim().toLowerCase()
    return [{ property, value: declaration.slice(separator + 1), text: declaration.trim() }]
  })
}

/** The stroke-part declarations of an element's inline `style`, each exactly as written. */
export function strokeStyleDeclarations(style: string | null): Array<{
  property: string
  important: boolean
  text: string
}> {
  return declarations(style)
    .filter(({ property }) => STROKE_PART_NAMES.includes(property))
    .map(({ property, value, text }) => ({ property, important: IMPORTANT.test(value), text }))
}

/**
 * The stroke parts the kept inline `style` draws with, as attributes (for the canvas and
 * the model): an `!important` declaration wins, then the last one.
 */
export function keptStyleParts(node: SceneNode): Record<string, string> {
  const parts: Record<string, string> = {}
  const important = new Set<string>()
  for (const { property, value } of declarations(node.attrs?.style)) {
    if (!STROKE_PART_NAMES.includes(property)) continue
    const flagged = IMPORTANT.test(value)
    if (important.has(property) && !flagged) continue
    if (flagged) important.add(property)
    parts[property] = value.replace(IMPORTANT, '').trim()
  }
  return parts
}

/**
 * Sets one kept stroke part (changes `attrs`): every own declaration of it, the attribute
 * and each one in the kept `style`, goes; a value is written once, in the style (at the
 * last declaration, `!important` when one was) if it was declared there, else as the attribute.
 */
function setKeptPart(attrs: Record<string, string>, name: string, value: string | undefined) {
  delete attrs[name]
  const style = declarations(attrs.style)
  const own = style.filter(({ property }) => property === name)
  if (own.length === 0) {
    if (value !== undefined) attrs[name] = value
    return
  }
  const flag = own.some((declaration) => IMPORTANT.test(declaration.value)) ? ' !important' : ''
  const next = style.flatMap((declaration) => {
    if (declaration.property !== name) return [declaration.text]
    return declaration === own.at(-1) && value !== undefined ? [`${name}:${value}${flag}`] : []
  })
  if (next.length > 0) attrs.style = next.join(';')
  else delete attrs.style
}

/**
 * The kept attributes after the layer's stroke becomes `stroke`, null when they stay. A new
 * paint or no stroke drops the kept paint and every own part (the model's stroke takes
 * over); beside a kept paint, each part the edit sets is written, the others stay as written.
 */
export function attrsAfterStrokeEdit(
  node: SceneNode,
  attrs: Record<string, string>,
  stroke: Stroke | null,
  parts: readonly StrokePart[] = [],
): Record<string, string> | null {
  if (attrs.stroke === undefined) return null
  const next = { ...attrs }
  if (!keepsPreservedPaint(node, 'stroke') || !stroke || stroke.paint.kind !== 'none') {
    delete next.stroke
    for (const name of STROKE_PART_NAMES) setKeptPart(next, name, undefined)
    return next
  }
  if (parts.length === 0) return null
  for (const part of parts)
    setKeptPart(next, STROKE_PARTS[part].name, STROKE_PARTS[part].write(stroke))
  return next
}

/** The stroke with `paint`; None for a kept stroke paint removes the stroke. */
export function strokeWithPaint(node: SceneNode, stroke: Stroke, paint: Paint): Stroke | null {
  return paint.kind === 'none' && keepsPreservedPaint(node, 'stroke') ? null : { ...stroke, paint }
}
