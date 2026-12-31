// SPDX-License-Identifier: Apache-2.0
/**
 * Blur and drop shadow of a layer (docs/spec/svg-effects.md, Filters): limits, the
 * filter markup the canvas and every SVG export write, and its region. DOM-free.
 */
import { escapeMarkup } from '@gladoffice/platform/escape'
import { getNodeOwnBBox, type BBox } from './geometry'
import { isMarkerKind } from './markers'
import type { BlendMode, DropShadow, NodeId, Project, SceneNode } from './types'

export const MAX_BLUR = 100
export const MAX_SHADOW_OFFSET = 1000

/** What Add shadow gives. */
export const DEFAULT_SHADOW: DropShadow = {
  x: 0,
  y: 4,
  blur: 4,
  color: '#000000',
  opacity: 0.35,
}

const clamp = (value: number, min: number, max: number) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : min

export const clampBlur = (value: number) => clamp(value, 0, MAX_BLUR)

/** A shadow with every value in range; `color` falls back to black when it is no `#rrggbb`. */
export function normalizeShadow(shadow: Partial<DropShadow>, base = DEFAULT_SHADOW): DropShadow {
  const color = shadow.color ?? base.color
  return {
    x: clamp(shadow.x ?? base.x, -MAX_SHADOW_OFFSET, MAX_SHADOW_OFFSET),
    y: clamp(shadow.y ?? base.y, -MAX_SHADOW_OFFSET, MAX_SHADOW_OFFSET),
    blur: clampBlur(shadow.blur ?? base.blur),
    color: /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : '#000000',
    opacity: clamp(shadow.opacity ?? base.opacity, 0, 1),
  }
}

/** Every blend mode but normal, in the order the panel lists them. */
export const BLEND_MODES: readonly BlendMode[] = [
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity',
]

export function isBlendMode(value: unknown): value is BlendMode {
  return BLEND_MODES.includes(value as BlendMode)
}

/** A layer's `mix-blend-mode` declaration joined to its kept `style`; undefined for none. */
export function blendStyle(node: SceneNode, kept = node.attrs?.style): string | undefined {
  if (!node.blend) return kept
  return [kept?.trim().replace(/;$/, ''), `mix-blend-mode:${node.blend}`].filter(Boolean).join(';')
}

export function hasEffects(node: SceneNode): boolean {
  return (node.blur ?? 0) > 0 || node.shadow !== undefined
}

/** The effect and marker fields of a stored node (the project file), clamped; invalid ones dropped. */
export function readEffects(
  object: Record<string, unknown>,
): Pick<SceneNode, 'blur' | 'shadow' | 'blend' | 'markerStart' | 'markerEnd'> {
  const result: Pick<SceneNode, 'blur' | 'shadow' | 'blend' | 'markerStart' | 'markerEnd'> = {}
  if (typeof object.blur === 'number' && clampBlur(object.blur) > 0)
    result.blur = clampBlur(object.blur)
  const shadow = object.shadow
  if (shadow && typeof shadow === 'object') {
    const fields = shadow as Record<string, unknown>
    const number = (key: string) => (typeof fields[key] === 'number' ? fields[key] : undefined)
    result.shadow = normalizeShadow({
      x: number('x'),
      y: number('y'),
      blur: number('blur'),
      opacity: number('opacity'),
      color: typeof fields.color === 'string' ? fields.color : undefined,
    })
  }
  if (isBlendMode(object.blend)) result.blend = object.blend
  if (isMarkerKind(object.markerStart)) result.markerStart = object.markerStart
  if (isMarkerKind(object.markerEnd)) result.markerEnd = object.markerEnd
  return result
}

const format = (value: number) =>
  Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)))

/**
 * The region a layer's filter draws in, in the coordinates it is drawn in (its `origin`):
 * its box grown by three times each blur and the shadow's offset, joined with the artboard
 * grown by its own size on every side (so an animated or moved layer is not cut, and a flat
 * line draws).
 */
export function filterRegion(project: Project, id: NodeId): BBox {
  const node = project.nodes[id]
  const own = getNodeOwnBBox(project, id)
  const shadow = node?.shadow
  const margin =
    3 * (node?.blur ?? 0) +
    (shadow ? 3 * shadow.blur + Math.max(Math.abs(shadow.x), Math.abs(shadow.y)) : 0) +
    (node?.stroke?.width ?? 0)
  const { width, height } = project.whole ?? project
  const minX = Math.min(-width, own.x - margin)
  const minY = Math.min(-height, own.y - margin)
  const maxX = Math.max(2 * width, own.x + own.width + margin)
  const maxY = Math.max(2 * height, own.y + own.height + margin)
  const { x, y } = node?.origin ?? { x: 0, y: 0 }
  return { x: minX + x, y: minY + y, width: maxX - minX, height: maxY - minY }
}

/** The `<filter>` of a layer's blur and shadow; '' for a layer without either. */
export function filterMarkup(id: string, node: SceneNode, region: BBox): string {
  if (!hasEffects(node)) return ''
  const blur = node.blur ?? 0
  const primitives: string[] = []
  if (blur > 0) primitives.push(`<feGaussianBlur stdDeviation="${format(blur)}"/>`)
  if (node.shadow) {
    const { x, y, blur: spread, color, opacity } = node.shadow
    primitives.push(
      `<feDropShadow dx="${format(x)}" dy="${format(y)}" stdDeviation="${format(spread)}" flood-color="${escapeMarkup(color)}" flood-opacity="${format(opacity)}"/>`,
    )
  }
  return `<filter id="${escapeMarkup(id)}" filterUnits="userSpaceOnUse" x="${format(region.x)}" y="${format(region.y)}" width="${format(region.width)}" height="${format(region.height)}">${primitives.join('')}</filter>`
}
