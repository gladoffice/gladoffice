// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { CanvasElement, Page } from '../types'

interface Point {
  x: number
  y: number
}

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface RotatedRect extends Rect {
  rotation: number
}

const DEG = Math.PI / 180

export function rotatePoint(p: Point, center: Point, deg: number): Point {
  const rad = deg * DEG
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  const dx = p.x - center.x
  const dy = p.y - center.y
  return {
    x: center.x + dx * cos - dy * sin,
    y: center.y + dx * sin + dy * cos,
  }
}

export function rectCenter(r: Rect): Point {
  return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
}

/** The four corners of a rotated rect, in page space */
export function rectCorners(r: RotatedRect): Point[] {
  const c = rectCenter(r)
  return [
    { x: r.x, y: r.y },
    { x: r.x + r.width, y: r.y },
    { x: r.x + r.width, y: r.y + r.height },
    { x: r.x, y: r.y + r.height },
  ].map((p) => rotatePoint(p, c, r.rotation))
}

/** Axis-aligned bounding box of a rotated rect */
export function aabbOf(r: RotatedRect): Rect {
  if (!r.rotation) return { x: r.x, y: r.y, width: r.width, height: r.height }
  const pts = rectCorners(r)
  const xs = pts.map((p) => p.x)
  const ys = pts.map((p) => p.y)
  const minX = Math.min(...xs)
  const minY = Math.min(...ys)
  return { x: minX, y: minY, width: Math.max(...xs) - minX, height: Math.max(...ys) - minY }
}

export function unionRects(rects: Rect[]): Rect {
  const minX = Math.min(...rects.map((r) => r.x))
  const minY = Math.min(...rects.map((r) => r.y))
  const maxX = Math.max(...rects.map((r) => r.x + r.width))
  const maxY = Math.max(...rects.map((r) => r.y + r.height))
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY }
}

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

export function elementAabb(el: CanvasElement): Rect {
  return aabbOf({ x: el.x, y: el.y, width: el.width, height: el.height, rotation: el.rotation })
}

/** room for what an element draws outside its box (shadows, glows) */
const OVERHANG = 100

/**
 * The page with only the elements that can show above `height` (docs/spec/editors.md, Canvas
 * performance): a thumbnail of a long web page clips at its first screen, and the sections
 * below it would cost their whole drawing for nothing. Groups are looked into (their children
 * are placed from the group's corner), except turned or scaled ones, which are kept whole.
 * Unchanged lists keep their identity; the same page when nothing is left out.
 */
export function pageAbove(page: Page, height: number): Page {
  const limit = height + OVERHANG
  const keep = (els: CanvasElement[], oy: number): CanvasElement[] => {
    let out: CanvasElement[] | null = null
    els.forEach((el, i) => {
      let next: CanvasElement | null = el
      if (elementAabb(el).y + oy >= limit) next = null
      else if (el.type === 'group' && !el.rotation && !el.drawScale) {
        const children = keep(el.children, oy + el.y)
        if (children !== el.children) next = { ...el, children }
      }
      if (next !== el) out ??= els.slice(0, i)
      if (out && next) out.push(next)
    })
    return out ?? els
  }
  const elements = keep(page.elements, 0)
  return elements === page.elements ? page : { ...page, elements }
}

export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v))
}

/**
 * A canvas offset rounded to whole device pixels: at 100 % the page drawn there is as sharp
 * as its PNG export (an odd canvas size centres it half a pixel off; docs/spec/editors.md).
 */
export function onDevicePixels(pan: Point): Point {
  const ratio = globalThis.devicePixelRatio > 0 ? globalThis.devicePixelRatio : 1
  return { x: Math.round(pan.x * ratio) / ratio, y: Math.round(pan.y * ratio) / ratio }
}

/** Normalize degrees to [0, 360) */
export function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360
}

/** a side at `at` and its mirror about `c`, as [that side, the other] */
const mirror = (at: number, c: number): [number, number] => [at, 2 * c - at]

/**
 * Resize a rotated rect by dragging one of its handles, keeping the opposite
 * handle/edge anchored in page space (which is what users expect when the
 * element is rotated).
 *
 * `handle` is one of nw,n,ne,e,se,s,sw,w. The pointer position is in page
 * space. Returns the new rect (x/y/width/height) with the same rotation.
 */
export function resizeRotatedRect(
  start: RotatedRect,
  handle: string,
  pointer: Point,
  opts: { keepAspect?: boolean; fromCenter?: boolean; minW?: number; minH?: number } = {},
): Rect {
  const { keepAspect = false, fromCenter = false, minW = 4, minH = 4 } = opts
  const center = rectCenter(start)
  // pointer in the element's local (unrotated) space
  const local = rotatePoint(pointer, center, -start.rotation)

  let left = start.x
  let top = start.y
  let right = start.x + start.width
  let bottom = start.y + start.height

  const a = handleAnchor(handle, start) // local-space anchor (fixed point/edge)

  if (handle.includes('w')) left = Math.min(local.x, right - minW)
  if (handle.includes('e')) right = Math.max(local.x, left + minW)
  if (handle.includes('n')) top = Math.min(local.y, bottom - minH)
  if (handle.includes('s')) bottom = Math.max(local.y, top + minH)
  // about the centre (Ctrl/⌘): the dragged sides set half the size, the others mirror them
  if (fromCenter) {
    if (handle.includes('w'))
      [left, right] = mirror(Math.min(local.x, center.x - minW / 2), center.x)
    if (handle.includes('e'))
      [right, left] = mirror(Math.max(local.x, center.x + minW / 2), center.x)
    if (handle.includes('n'))
      [top, bottom] = mirror(Math.min(local.y, center.y - minH / 2), center.y)
    if (handle.includes('s'))
      [bottom, top] = mirror(Math.max(local.y, center.y + minH / 2), center.y)
  }

  if (keepAspect && start.width > 0 && start.height > 0) {
    const aspect = start.width / start.height
    let w = right - left
    let h = bottom - top
    const isCorner = handle.length === 2
    if (isCorner) {
      // pick the dominant axis
      if (w / aspect > h) h = w / aspect
      else w = h * aspect
      if (fromCenter)
        [left, right, top, bottom] = [
          center.x - w / 2,
          center.x + w / 2,
          center.y - h / 2,
          center.y + h / 2,
        ]
      else {
        if (handle.includes('w')) left = right - w
        else right = left + w
        if (handle.includes('n')) top = bottom - h
        else bottom = top + h
      }
    } else if (handle === 'e' || handle === 'w') {
      h = w / aspect
      const cy = (top + bottom) / 2
      top = cy - h / 2
      bottom = cy + h / 2
    } else {
      w = h * aspect
      const cx = (left + right) / 2
      left = cx - w / 2
      right = cx + w / 2
    }
  }

  const next: Rect = { x: left, y: top, width: right - left, height: bottom - top }

  // about the centre the centre stays put, turned or not
  if (!start.rotation || fromCenter) return next

  // Re-anchor: the anchor point must stay fixed in page space after rotation
  // (rotation happens around the *new* center).
  const newCenter = rectCenter(next)
  const anchorBefore = rotatePoint(a, center, start.rotation)
  const anchorLocalAfter = handleAnchor(handle, next)
  const anchorAfter = rotatePoint(anchorLocalAfter, newCenter, start.rotation)
  return {
    ...next,
    x: next.x + (anchorBefore.x - anchorAfter.x),
    y: next.y + (anchorBefore.y - anchorAfter.y),
  }
}

/** Local-space fixed point for a resize handle (the opposite corner/edge midpoint) */
function handleAnchor(handle: string, r: Rect): Point {
  const cx = r.x + r.width / 2
  const cy = r.y + r.height / 2
  switch (handle) {
    case 'nw':
      return { x: r.x + r.width, y: r.y + r.height }
    case 'ne':
      return { x: r.x, y: r.y + r.height }
    case 'se':
      return { x: r.x, y: r.y }
    case 'sw':
      return { x: r.x + r.width, y: r.y }
    case 'n':
      return { x: cx, y: r.y + r.height }
    case 's':
      return { x: cx, y: r.y }
    case 'w':
      return { x: r.x + r.width, y: cy }
    case 'e':
      return { x: r.x, y: cy }
    default:
      return { x: cx, y: cy }
  }
}

/** Angle in degrees of pointer relative to a center, 0 = up, clockwise */
export function angleFrom(center: Point, p: Point): number {
  return normalizeDeg((Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI + 90)
}
