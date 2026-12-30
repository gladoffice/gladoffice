// SPDX-License-Identifier: Apache-2.0
import type { Paint, SceneNode, Stroke, Transform } from '../../model/types'
import { leavesPaint } from '../../io/svg-serialization'
import { hasEffects } from '../../model/effects'
import { drawnMarkers } from '../../model/markers'

type Attributes = Record<string, string | number | undefined>

function number(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(4)))
}

export function transformToSvg(transform: Transform): string {
  const { x, y, rotation, scaleX, scaleY, anchorX, anchorY } = transform
  const skewX = transform.skewX ?? 0
  return [
    `translate(${number(x)} ${number(y)})`,
    `rotate(${number(rotation)} ${number(anchorX)} ${number(anchorY)})`,
    `translate(${number(anchorX)} ${number(anchorY)})`,
    `scale(${number(scaleX)} ${number(scaleY)})`,
    ...(skewX === 0 ? [] : [`skewX(${number(skewX)})`]),
    `translate(${number(-anchorX)} ${number(-anchorY)})`,
  ].join(' ')
}

/** Svelte context key of the tab's render-id prefix (`io/render-ids.ts`). */
export const RENDER_ID_PREFIX = Symbol('render-id-prefix')

/**
 * Svelte context key set (to true) under an onion-skin ghost: its nodes carry no
 * `data-node-id`, so hit-testing and the canvas's queries never find a ghost (svg-bones.md,
 * Onion skin and motion paths).
 */
export const GHOST_RENDER = Symbol('ghost-render')

/**
 * Svelte context key of the text being edited in place: getters of its layer's id and of the
 * typed text. The canvas draws that layer with the typed text, so the text the editing box
 * shows is the drawing itself (docs/spec/svg-editor.md, Text); only that layer reads the
 * value, so a keystroke redraws one layer.
 */
export const TEXT_DRAFT = Symbol('text-draft')
export interface TextDraftView {
  id: () => string | undefined
  value: () => string
}

/** A gradient's id on the canvas; `prefix` keeps it unique to this tab. */
export function gradientId(nodeId: string, target: 'fill' | 'stroke', prefix = ''): string {
  return `${prefix}paint-${target}-${nodeId.replace(/[^a-zA-Z0-9_-]/g, '-')}`
}

/** A layer's blur and shadow filter id on the canvas (docs/spec/svg-effects.md). */
export function filterId(nodeId: string, prefix = ''): string {
  return `${prefix}effects-${nodeId.replace(/[^a-zA-Z0-9_-]/g, '-')}`
}

/** A layer's start or end `<marker>` id on the canvas (docs/spec/svg-effects.md, Markers). */
export function markerId(nodeId: string, end: 'start' | 'end', prefix = ''): string {
  return `${prefix}marker-${end}-${nodeId.replace(/[^a-zA-Z0-9_-]/g, '-')}`
}

/** A clipping group's `<clipPath>` id on the canvas (docs/spec/svg-effects.md, Clipping). */
export function clipId(nodeId: string, prefix = ''): string {
  return `${prefix}clip-${nodeId.replace(/[^a-zA-Z0-9_-]/g, '-')}`
}

export function maskId(nodeId: string, prefix = ''): string {
  return `${prefix}mask-${nodeId.replace(/[^a-zA-Z0-9_-]/g, '-')}`
}

/** The `filter` of a layer with a blur or shadow (it wins over a kept one), its blend mode and markers. */
export function effectAttributes(node: SceneNode, prefix = ''): Attributes {
  const markers = drawnMarkers(node)
  return {
    ...(hasEffects(node) ? { filter: `url(#${filterId(node.id, prefix)})` } : {}),
    ...(node.blend ? { style: `mix-blend-mode:${node.blend}` } : {}),
    ...(markers.start ? { 'marker-start': `url(#${markerId(node.id, 'start', prefix)})` } : {}),
    ...(markers.end ? { 'marker-end': `url(#${markerId(node.id, 'end', prefix)})` } : {}),
  }
}

function paintValue(
  paint: Paint,
  nodeId: string,
  target: 'fill' | 'stroke',
  prefix: string,
): string {
  if (paint.kind === 'none') return 'none'
  if (paint.kind === 'solid') return paint.color
  return `url(#${gradientId(nodeId, target, prefix)})`
}

function strokeAttributes(stroke: Stroke | null, nodeId: string, prefix: string): Attributes {
  if (!stroke) return { stroke: 'none' }
  return {
    stroke: paintValue(stroke.paint, nodeId, 'stroke', prefix),
    'stroke-width': stroke.width,
    'stroke-linecap': stroke.cap,
    'stroke-linejoin': stroke.join,
    'stroke-dasharray': stroke.dash.length > 0 ? stroke.dash.join(' ') : 'none',
    'stroke-dashoffset': stroke.dashOffset,
  }
}

/**
 * Preserved attributes render as written — `clip-path`, `filter`, `mask` and the
 * original `id` resolve against the injected `preserved.defs`. Callers put them
 * first and the mapped attributes last, so the mapped value always wins, exactly
 * as in the exporter.
 */
function preservedAttributes(node: SceneNode): Record<string, string> {
  const { style: _style, ...attributes } = node.attrs ?? {}
  return attributes
}

/**
 * Preserved attributes, then the modelled paint and opacity of a shape, or of a group, whose
 * paint a clone or other kept markup in it takes, as in the file.
 */
export function shapeAttributes(node: SceneNode, prefix = ''): Attributes {
  const { origin } = node
  return {
    ...preservedAttributes(node),
    // the shape is drawn at its origin: this takes it back to its own 0,0
    ...(origin ? { transform: `translate(${-origin.x} ${-origin.y})` } : {}),
    // A paint the importer could not map stays in `attrs`; the canvas lets it show
    // through exactly like the exporter does.
    ...(leavesPaint(node, 'fill') ? {} : { fill: paintValue(node.fill, node.id, 'fill', prefix) }),
    opacity: node.opacity,
    ...strokeAttributes(node.stroke, node.id, prefix),
    // a kept stroke paint draws as written, with the model's width, cap, join and dash
    ...(leavesPaint(node, 'stroke') ? { stroke: node.attrs?.stroke } : {}),
    ...effectAttributes(node, prefix),
  }
}

export function polygonPoints(points: Array<{ x: number; y: number }>): string {
  return points.map((point) => `${number(point.x)},${number(point.y)}`).join(' ')
}
