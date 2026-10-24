// SPDX-License-Identifier: Apache-2.0
// From artboard (same author as GladOffice); see NOTICE.
import type { CanvasElement, Page } from '../types'
import { rectCenter, rotatePoint, type RotatedRect } from './geometry'

export interface Placement extends RotatedRect {
  /** rotation accumulated from ancestors only (excludes the element's own) */
  ancestorRotation: number
  /** true when nested inside a group */
  nested: boolean
}

/**
 * Page-space placement of an element, accounting for group ancestors.
 * Returns null when the id is not on the page.
 */
export function pagePlacement(page: Page, id: string): Placement | null {
  const walk = (
    els: CanvasElement[],
    originX: number,
    originY: number,
    accRotation: number,
    pivots: { center: { x: number; y: number }; rotation: number }[],
    nested: boolean,
  ): Placement | null => {
    for (const el of els) {
      // raw position in page space before ancestor rotations
      const raw = { x: el.x + originX, y: el.y + originY, width: el.width, height: el.height }
      // apply each ancestor rotation to the element center
      let center = rectCenter(raw)
      for (const p of pivots) center = rotatePoint(center, p.center, p.rotation)

      if (el.id === id) {
        return {
          x: center.x - el.width / 2,
          y: center.y - el.height / 2,
          width: el.width,
          height: el.height,
          rotation: accRotation + el.rotation,
          ancestorRotation: accRotation,
          nested,
        }
      }
      if (el.type === 'group') {
        const hit = walk(
          el.children,
          raw.x,
          raw.y,
          accRotation + el.rotation,
          el.rotation ? [{ center: rectCenter(raw), rotation: el.rotation }, ...pivots] : pivots,
          true,
        )
        if (hit) return hit
      }
    }
    return null
  }
  return walk(page.elements, 0, 0, 0, [], false)
}

/**
 * Every element of the page with its page-space placement, in paint order (a group
 * before its children), in one walk: what `pagePlacement` gives for each id.
 * `skip` leaves an element and its children out (e.g. hidden ones).
 */
export function pagePlacements(
  page: Page,
  skip: (el: CanvasElement) => boolean = () => false,
): { el: CanvasElement; place: Placement; group?: string }[] {
  const out: { el: CanvasElement; place: Placement; group?: string }[] = []
  const walk = (
    els: CanvasElement[],
    originX: number,
    originY: number,
    accRotation: number,
    pivots: { center: { x: number; y: number }; rotation: number }[],
    group: string | undefined,
  ) => {
    for (const el of els) {
      if (skip(el)) continue
      const raw = { x: el.x + originX, y: el.y + originY, width: el.width, height: el.height }
      let center = rectCenter(raw)
      for (const p of pivots) center = rotatePoint(center, p.center, p.rotation)
      out.push({
        el,
        place: {
          x: center.x - el.width / 2,
          y: center.y - el.height / 2,
          width: el.width,
          height: el.height,
          rotation: accRotation + el.rotation,
          ancestorRotation: accRotation,
          nested: group !== undefined,
        },
        ...(group !== undefined ? { group } : {}),
      })
      if (el.type === 'group')
        walk(
          el.children,
          raw.x,
          raw.y,
          accRotation + el.rotation,
          el.rotation ? [{ center: rectCenter(raw), rotation: el.rotation }, ...pivots] : pivots,
          el.id,
        )
    }
  }
  walk(page.elements, 0, 0, 0, [], undefined)
  return out
}

/** Convert a page-space delta into an element's parent-local delta */
export function deltaToLocal(dx: number, dy: number, ancestorRotation: number) {
  if (!ancestorRotation) return { dx, dy }
  const rad = (-ancestorRotation * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  return { dx: dx * cos - dy * sin, dy: dx * sin + dy * cos }
}

/** Top-level element that contains (or is) the given id */
export function topLevelAncestorId(page: Page, id: string): string | null {
  const contains = (el: CanvasElement): boolean => {
    if (el.id === id) return true
    if (el.type === 'group') return el.children.some(contains)
    return false
  }
  for (const el of page.elements) {
    if (contains(el)) return el.id
  }
  return null
}
