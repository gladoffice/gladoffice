// SPDX-License-Identifier: Apache-2.0
// Layout frames (docs/spec/editors.md, Auto layout and breakpoints › Layout frames): a group
// with auto layout, and its ground, the shape or picture behind it whose look the editor
// shows as the frame's. Pure.
import type { CanvasElement, GroupElement, ImageElement, ShapeElement } from '../../types'

export type Ground = ShapeElement | ImageElement

/** a group with auto layout */
export const isLayoutFrame = (el: CanvasElement | undefined): el is GroupElement =>
  el?.type === 'group' && !!el.autoLayout

const near = (a: number, b: number) => Math.abs(a - b) <= 1

/**
 * The frame's ground: its one child that is a shape or a picture, shown, out of the flow
 * (`absolute`), covering the frame's stored box and painted behind every child in the flow.
 * Null when there is none or more than one (no clear ground).
 */
export function groundOf(frame: GroupElement): Ground | null {
  if (!frame.autoLayout) return null
  const firstFlow = frame.children.findIndex((c) => !c.layout?.absolute)
  const behind = firstFlow < 0 ? frame.children : frame.children.slice(0, firstFlow)
  const found = behind.filter(
    (c): c is Ground =>
      (c.type === 'shape' || c.type === 'image') &&
      !c.hidden &&
      !!c.layout?.absolute &&
      near(c.x, 0) &&
      near(c.y, 0) &&
      near(c.width, frame.width) &&
      near(c.height, frame.height),
  )
  return found.length === 1 ? found[0]! : null
}

const ROUNDED = 'rounded-rect'
/** the rounded rectangle's default corner (PowerPoint's roundRect `adj`) */
const DEFAULT_ADJ = 16667

/** the ground's corner radius in px; null where it is not a plain or rounded rectangle */
export function cornerRadiusOf(g: Ground): number | null {
  if (g.type === 'image') return g.mask || typeof g.radius !== 'number' ? null : g.radius
  if (g.path) return null
  if (g.shapeId === 'rect') return 0
  if (g.shapeId !== ROUNDED) return null
  const adj = g.adjust?.adj ?? DEFAULT_ADJ
  return Math.round((Math.min(g.width, g.height) * adj) / 100000)
}

/** sets the ground's corner radius (px) on a draft: a rectangle at 0, else a rounded one */
export function setCornerRadius(g: Ground, px: number) {
  const r = Math.max(0, px)
  if (g.type === 'image') {
    g.radius = r
    return
  }
  if (r === 0) {
    g.shapeId = 'rect'
    delete g.adjust
    return
  }
  const side = Math.min(g.width, g.height)
  g.shapeId = ROUNDED
  g.adjust = {
    ...(g.adjust ?? {}),
    adj: Math.round(Math.min(50000, side ? (r / side) * 100000 : 0)),
  }
}

/** the ground's border: colour and width */
export function borderOf(g: Ground): { color: string; width: number } {
  if (g.type === 'image') return { color: g.borderColor ?? '#000000', width: g.borderWidth ?? 0 }
  return { color: g.stroke ?? '#000000', width: g.strokeWidth ?? 0 }
}

/** sets the ground's border on a draft */
export function setBorder(g: Ground, patch: { color?: string; width?: number }) {
  if (g.type === 'image') {
    if (patch.color !== undefined) g.borderColor = patch.color
    if (patch.width !== undefined) g.borderWidth = Math.max(0, patch.width)
    return
  }
  if (patch.color !== undefined) {
    g.stroke = patch.color
    delete g.strokeGradient
  }
  if (patch.width !== undefined) g.strokeWidth = Math.max(0, patch.width)
}
