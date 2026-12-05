// SPDX-License-Identifier: Apache-2.0
// Paints the model cannot hold (a pattern, an unmapped gradient, `context-stroke`,
// `currentColor`), kept as written in a layer's `attrs` with the layer's own stroke parts
// (docs/spec/svg-editor.md, Kept paints).
import { findParentId, formatSvgNumber } from './geometry'
import type { Paint, Project, SceneNode, Stroke } from './types'

/**
 * A kept `fill`, `stroke` or stroke part the layer inherits rather than sets: never
 * exported, resolved from the ancestors when the layer leaves them.
 */
export const INHERITED_PAINT = 'inherit'

interface StrokePart {
  /** The property's initial value, as written. */
  initial: string
  /** The model stroke's value, as written. */
  write: (stroke: Stroke) => string
}

/**
 * The stroke's parts as the export writes them. Beside a kept stroke paint, `attrs` holds
 * every part: the layer's own value as written, or `inherit`.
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

const PART_NAMES = Object.keys(STROKE_PARTS)

/** The kept names: the paints and the stroke parts. */
const KEPT_NAMES = new Set(['fill', 'stroke', ...PART_NAMES])

/**
 * A `none` paint yields to the original value the importer could not map, so an
 * unmappable `fill="url(#turned)"` (a gradientTransform) survives the round-trip. Editing the paint drops
 * the preserved value (see `SetNodePropsCommand`), and the canvas follows the same
 * rule so what is rendered and what is exported agree.
 */
export function keepsPreservedPaint(node: SceneNode, target: 'fill' | 'stroke'): boolean {
  const paint = target === 'fill' ? node.fill : (node.stroke?.paint ?? { kind: 'none' as const })
  return paint.kind === 'none' && node.attrs?.[target] !== undefined
}

function declarations(style: string): Array<[string, string]> {
  return style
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

function styleDeclares(style: string | undefined, name: string): boolean {
  return style !== undefined && declarations(style).some(([property]) => property === name)
}

/**
 * Writes a kept value (or takes it away) in `attrs`, which it changes. A value declared in
 * the kept inline `style` changes there too, so it keeps its precedence.
 */
export function setKeptValue(
  attrs: Record<string, string>,
  name: string,
  value: string | undefined,
): void {
  if (value === undefined) delete attrs[name]
  else attrs[name] = value
  if (!styleDeclares(attrs.style, name)) return
  const style = declarations(attrs.style!)
    .flatMap(([property, current]) =>
      property !== name
        ? [`${property}:${current}`]
        : value === undefined
          ? []
          : [`${name}:${value}`],
    )
    .join(';')
  if (style) attrs.style = style
  else delete attrs.style
}

/**
 * Whether the export leaves a kept attribute out: an inherited one, or one the kept inline
 * `style` declares (written there).
 */
export function keptAttributeOmitted(
  attrs: Record<string, string>,
  name: string,
  value: string,
): boolean {
  return KEPT_NAMES.has(name) && (value === INHERITED_PAINT || styleDeclares(attrs.style, name))
}

/**
 * The kept attributes after the layer's stroke becomes `stroke`. No stroke drops the kept
 * paint and parts; a new paint drops the kept paint and keeps the parts as written; each
 * part the edit changes is written in place of the kept one.
 */
export function attrsAfterStrokeEdit(
  node: SceneNode,
  attrs: Record<string, string>,
  stroke: Stroke | null,
): Record<string, string> {
  const next = { ...attrs }
  if (stroke === null) {
    for (const name of ['stroke', ...PART_NAMES]) setKeptValue(next, name, undefined)
    return next
  }
  if (stroke.paint.kind !== 'none') setKeptValue(next, 'stroke', undefined)
  const current = node.stroke
  if (!current) return next
  for (const [name, { write }] of Object.entries(STROKE_PARTS)) {
    if (next[name] === undefined) continue
    const value = write(stroke)
    if (value !== write(current)) setKeptValue(next, name, value)
  }
  return next
}

/** The stroke with `paint`; None for a kept stroke paint removes the stroke. */
export function strokeWithPaint(node: SceneNode, stroke: Stroke, paint: Paint): Stroke | null {
  return paint.kind === 'none' && keepsPreservedPaint(node, 'stroke') ? null : { ...stroke, paint }
}

/** The layer's kept paints, parts and `color`; undefined without any. */
export function keptPaintAttributes(node: SceneNode): Record<string, string> | undefined {
  const entries = ['color', ...KEPT_NAMES].flatMap((name) => {
    const value = node.attrs?.[name]
    return value === undefined ? [] : [[name, value] as const]
  })
  return entries.length > 0 ? Object.fromEntries(entries) : undefined
}

/** A group the editor makes around layers sets no paint: they keep inheriting theirs. */
export function inheritingGroup<T extends SceneNode>(group: T): T {
  return {
    ...group,
    fill: { kind: 'none' },
    stroke: null,
    attrs: { ...group.attrs, fill: INHERITED_PAINT, stroke: INHERITED_PAINT },
  }
}

/** The root's inherited paint, as the canvas draws it around the layers. */
const ROOT_PAINT = ['color', 'fill', 'stroke', ...PART_NAMES]

export function rootPaintAttributes(project: Project): Record<string, string> {
  const root = project.preserved?.rootAttributes ?? {}
  return Object.fromEntries(ROOT_PAINT.flatMap((name) => (root[name] ? [[name, root[name]]] : [])))
}

/** What the ancestors give a kept name: a value as written, a model paint, or nothing. */
function inheritedFrom(project: Project, id: string, name: string): string | Paint | undefined {
  for (let parentId = findParentId(project, id); parentId;) {
    const parent = project.nodes[parentId]!
    const kept = parent.attrs?.[name]
    if (kept !== undefined && kept !== INHERITED_PAINT) return kept
    if (kept === undefined) {
      if (name === 'fill') return parent.fill
      if (name === 'stroke') return parent.stroke?.paint ?? { kind: 'none' }
      const part = STROKE_PARTS[name]
      if (part && parent.stroke) return part.write(parent.stroke)
    }
    parentId = findParentId(project, parentId)
  }
  return project.preserved?.rootAttributes?.[name]
}

/**
 * The layer with every kept value it inherits written on it, so it keeps its look when it
 * leaves its ancestors (Ungroup, a move into another group, copy, a boolean).
 */
export function materializeKeptPaint(project: Project, id: string): SceneNode {
  const node = project.nodes[id]!
  const usesColor = (kept: Record<string, string>) =>
    kept.color === undefined &&
    [kept.fill, kept.stroke].some((value) => /currentcolor/i.test(value ?? ''))
  if (
    !node.attrs ||
    (![...KEPT_NAMES].some((name) => node.attrs![name] === INHERITED_PAINT) &&
      !usesColor(node.attrs))
  )
    return node
  const attrs = { ...node.attrs }
  let { fill, stroke } = node
  for (const name of ['fill', 'stroke', ...PART_NAMES]) {
    if (attrs[name] !== INHERITED_PAINT) continue
    const value = inheritedFrom(project, id, name)
    if (typeof value === 'string') {
      setKeptValue(attrs, name, value)
      continue
    }
    setKeptValue(attrs, name, undefined)
    if (name === 'fill') fill = value ?? { kind: 'solid', color: '#000000' }
    if (name === 'stroke' && (value === undefined || value.kind === 'none')) {
      stroke = null
      for (const part of PART_NAMES) setKeptValue(attrs, part, undefined)
    } else if (name === 'stroke' && stroke) stroke = { ...stroke, paint: value! }
  }
  // `currentColor` takes the inherited `color`
  if (usesColor(attrs)) {
    const color = inheritedFrom(project, id, 'color')
    if (typeof color === 'string') attrs.color = color
  }
  return { ...node, fill, stroke, attrs }
}
