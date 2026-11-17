// SPDX-License-Identifier: Apache-2.0
// Pictures cut to a shape (docs/spec/editors.md, Pictures cut to a shape): the one
// outline every renderer draws a picture with, so the canvas, the SVG export and
// PowerPoint agree on which of `mask` and `radius` wins.
import type { ImageElement } from '../types'
import { roundedRectRadius } from '../data/adjust'
import { isShapeId, shapeGeometry } from '../data/shapes'
import { scalePath } from './pathCommands'
// a corner radius is a picture's, never a shape's: the message the ops and validator give
export { RADIUS_HINT } from '../template-rules/composite-rules.mjs'

/**
 * The Crop to shape menu, in its order: the shapes a picture is usually cut to (the
 * rounded rectangle and the circle are written as `radius`, the rest as `mask`), and
 * the masks templates are recommended to use (packages/templates/AUTHORING.md).
 */
export const MASKS = [
  'rounded-rect',
  'circle',
  'squircle',
  'pill',
  'arch',
  'blob-1',
  'blob-2',
  'blob-3',
  'cloud',
  'droplet',
  'leaf',
  'heart',
  'flower-5',
  'flower-8',
  'star-5',
  'seal',
  'hexagon',
  'diamond',
  'speech-bubble',
] as const

/** The rounded rectangle of the menu: a corner radius of 12 % of the shorter side. */
export const roundedRadius = (el: { width: number; height: number }) =>
  Math.round(roundedRectRadius(el.width, el.height))

/** The shape a picture is cut to: its mask when the library knows it, else none. */
export function imageMask(el: Pick<ImageElement, 'mask'>): string | undefined {
  return isShapeId(el.mask) ? el.mask : undefined
}

/** What the menu shows as chosen: the mask, the circle, a rounded rectangle, or none. */
export function maskChoice(el: Pick<ImageElement, 'mask' | 'radius'>): string | undefined {
  const mask = imageMask(el)
  if (mask) return mask
  if (el.radius === 'circle') return 'circle'
  return el.radius > 0 ? 'rounded-rect' : undefined
}

/**
 * The outline a masked picture is clipped to, in the element's own px (an SVG path with
 * its fill rule), the shape's aspect-aware outline at that size; null when the picture
 * has no known mask and draws with its radius.
 */
export function maskOutline(
  el: Pick<ImageElement, 'mask' | 'width' | 'height'>,
): { d: string; fillRule?: 'evenodd' } | null {
  const mask = imageMask(el)
  if (!mask) return null
  const geometry = shapeGeometry({ shapeId: mask, width: el.width, height: el.height })
  return {
    d: scalePath(geometry.d, el.width / 100, el.height / 100),
    ...(geometry.fillRule ? { fillRule: geometry.fillRule } : {}),
  }
}

/** The outline as a CSS `clip-path` value. */
export function maskClipPath(outline: { d: string; fillRule?: 'evenodd' }): string {
  return `path(${outline.fillRule ? 'evenodd, ' : ''}"${outline.d}")`
}
