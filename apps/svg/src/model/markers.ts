// SPDX-License-Identifier: Apache-2.0
/**
 * End markers of lines, paths and polygons (docs/spec/svg-effects.md, Markers): the kinds and
 * the `<marker>` the canvas and every SVG export write. DOM-free.
 */
import { escapeMarkup } from '@gladoffice/platform/escape'
import type { MarkerKind, SceneNode } from './types'

export const MARKER_KINDS: readonly MarkerKind[] = ['arrow', 'triangle', 'circle', 'square', 'bar']

/** Marks a marker the editor wrote, so a plain copy of the drawing opens with it again. */
export const MARKER_ATTRIBUTE = 'data-gladoffice-marker'

export function isMarkerKind(value: unknown): value is MarkerKind {
  return MARKER_KINDS.includes(value as MarkerKind)
}

/** The layers that take markers: SVG draws them on lines, paths and polygons. */
export function takesMarkers(node: SceneNode): boolean {
  return node.type === 'line' || node.type === 'path' || node.type === 'polygon'
}

/**
 * The ends a layer draws markers at: only with a stroke, whose width sizes them, and never
 * beside a kept stroke paint (its colour is unknown; its markers stay as they were).
 */
export function drawnMarkers(node: SceneNode): { start?: MarkerKind; end?: MarkerKind } {
  if (!node.stroke || !takesMarkers(node)) return {}
  if (node.stroke.paint.kind === 'none' && node.attrs?.stroke !== undefined) return {}
  return {
    ...(node.markerStart ? { start: node.markerStart } : {}),
    ...(node.markerEnd ? { end: node.markerEnd } : {}),
  }
}

/** The colour of a layer's markers: its stroke's solid colour, a gradient's first stop. */
export function markerColor(node: SceneNode): string {
  const paint = node.stroke?.paint
  if (paint?.kind === 'solid') return paint.color
  if (paint?.kind === 'linear-gradient') return paint.stops[0]?.color ?? '#000000'
  return '#000000'
}

/** Each kind drawn in a 10 × 10 box around the end point, pointing along +x. */
const SHAPES: Record<MarkerKind, { refX: number; shape: (color: string) => string }> = {
  arrow: {
    refX: 3,
    shape: (color) =>
      `<path d="M-4 -5 L4 0 L-4 5" fill="none" stroke="${color}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>`,
  },
  triangle: { refX: 3, shape: (color) => `<path d="M-5 -5 L5 0 L-5 5 Z" fill="${color}"/>` },
  circle: { refX: 0, shape: (color) => `<circle r="4" fill="${color}"/>` },
  square: {
    refX: 0,
    shape: (color) => `<rect x="-4" y="-4" width="8" height="8" fill="${color}"/>`,
  },
  bar: { refX: 0, shape: (color) => `<rect x="-1" y="-5" width="2" height="10" fill="${color}"/>` },
}

/**
 * A `<marker>` four stroke widths wide that turns with the line; the start marker is
 * turned round (`auto-start-reverse`) so both point outwards.
 */
export function markerMarkup(id: string, kind: MarkerKind, color: string): string {
  const { refX, shape } = SHAPES[kind]
  return `<marker id="${escapeMarkup(id)}" ${MARKER_ATTRIBUTE}="${kind}" viewBox="-5 -5 10 10" refX="${refX}" refY="0" markerWidth="4" markerHeight="4" markerUnits="strokeWidth" orient="auto-start-reverse">${shape(escapeMarkup(color))}</marker>`
}
