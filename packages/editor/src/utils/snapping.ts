import type { Page } from '../types'
import { elementAabb, type Rect } from './geometry'

export interface SnapLine {
  orientation: 'v' | 'h'
  /** page-space position of the line */
  position: number
  /** extent of the line for drawing (page space) */
  from: number
  to: number
}

export interface SnapResult {
  dx: number
  dy: number
  lines: SnapLine[]
}

interface SnapCandidates {
  v: number[]
  h: number[]
}

/** Snap positions from the page itself and from sibling elements */
export function collectSnapCandidates(
  page: Page,
  pageWidth: number,
  pageHeight: number,
  excludeIds: Set<string>,
): SnapCandidates {
  const v: number[] = [0, pageWidth / 2, pageWidth]
  const h: number[] = [0, pageHeight / 2, pageHeight]
  for (const el of page.elements) {
    if (excludeIds.has(el.id) || el.hidden) continue
    const r = elementAabb(el)
    v.push(r.x, r.x + r.width / 2, r.x + r.width)
    h.push(r.y, r.y + r.height / 2, r.y + r.height)
  }
  return { v, h }
}

/**
 * Given a moving AABB, find the best snap within `threshold` page px.
 * Tests the box's left/center/right against vertical candidates and
 * top/middle/bottom against horizontal ones.
 */
export function snapRect(
  rect: Rect,
  candidates: SnapCandidates,
  threshold: number,
): SnapResult {
  const edgesV = [rect.x, rect.x + rect.width / 2, rect.x + rect.width]
  const edgesH = [rect.y, rect.y + rect.height / 2, rect.y + rect.height]

  let bestDx: number | null = null
  let bestDy: number | null = null
  let vLine = 0
  let hLine = 0

  for (const edge of edgesV) {
    for (const c of candidates.v) {
      const d = c - edge
      if (Math.abs(d) <= threshold && (bestDx === null || Math.abs(d) < Math.abs(bestDx))) {
        bestDx = d
        vLine = c
      }
    }
  }
  for (const edge of edgesH) {
    for (const c of candidates.h) {
      const d = c - edge
      if (Math.abs(d) <= threshold && (bestDy === null || Math.abs(d) < Math.abs(bestDy))) {
        bestDy = d
        hLine = c
      }
    }
  }

  const lines: SnapLine[] = []
  if (bestDx !== null) lines.push({ orientation: 'v', position: vLine, from: 0, to: 1 })
  if (bestDy !== null) lines.push({ orientation: 'h', position: hLine, from: 0, to: 1 })

  return { dx: bestDx ?? 0, dy: bestDy ?? 0, lines }
}
