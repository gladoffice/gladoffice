// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
import type { Guide, Page } from '../types'
import { elementAabb, type Rect } from './geometry'

export interface SnapLine {
  orientation: 'v' | 'h'
  /** page-space position of the line */
  position: number
  /** extent of the line for drawing (page space) */
  from: number
  to: number
  /**
   * 'gap' marks an equal-spacing measurement: a segment running along the
   * orientation's cross axis ('h' = horizontal segment at y=position from x=from
   * to x=to), labelled with its length.
   */
  kind?: 'gap'
}

interface SnapResult {
  dx: number
  dy: number
  lines: SnapLine[]
}

interface SnapCandidates {
  v: number[]
  h: number[]
  /** sibling boxes, for equal-spacing snaps */
  boxes: Rect[]
}

/** Snap positions from the page itself, its guides and sibling elements */
export function collectSnapCandidates(
  page: Page,
  pageWidth: number,
  pageHeight: number,
  excludeIds: Set<string>,
  /** the ruler guides on show */
  guides: readonly Guide[] = [],
): SnapCandidates {
  const v: number[] = [0, pageWidth / 2, pageWidth]
  const h: number[] = [0, pageHeight / 2, pageHeight]
  for (const g of guides) (g.orient === 'v' ? v : h).push(g.pos)
  const boxes: Rect[] = []
  for (const el of page.elements) {
    if (excludeIds.has(el.id) || el.hidden) continue
    const r = elementAabb(el)
    boxes.push(r)
    v.push(r.x, r.x + r.width / 2, r.x + r.width)
    h.push(r.y, r.y + r.height / 2, r.y + r.height)
  }
  return { v, h, boxes }
}

/**
 * Given a moving AABB, find the best snap within `threshold` page px.
 * Tests the box's left/center/right against vertical candidates and
 * top/middle/bottom against horizontal ones.
 */
export function snapRect(rect: Rect, candidates: SnapCandidates, threshold: number): SnapResult {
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

  // equal spacing: snaps an axis that has no alignment, and is also shown when
  // an alignment snap happens to leave the gaps equal
  if (candidates.boxes) {
    for (const axis of ['x', 'y'] as const) {
      const aligned = axis === 'x' ? bestDx : bestDy
      const probe =
        aligned === null
          ? rect
          : axis === 'x'
            ? { ...rect, x: rect.x + aligned }
            : { ...rect, y: rect.y + aligned }
      const gap = spacingSnap(probe, candidates.boxes, aligned === null ? threshold : 0.5, axis)
      if (!gap) continue
      if (aligned === null) {
        if (axis === 'x') bestDx = gap.delta
        else bestDy = gap.delta
      }
      lines.push(...gap.marks)
    }
  }

  return { dx: bestDx ?? 0, dy: bestDy ?? 0, lines }
}

// ───────────────────────────────────────────── equal spacing

interface Span {
  start: number
  end: number
  /** cross-axis extent, for where to draw the measurement */
  crossStart: number
  crossEnd: number
}

function spanOf(r: Rect, axis: 'x' | 'y'): Span {
  return axis === 'x'
    ? { start: r.x, end: r.x + r.width, crossStart: r.y, crossEnd: r.y + r.height }
    : { start: r.y, end: r.y + r.height, crossStart: r.x, crossEnd: r.x + r.width }
}

/**
 * Snap so the moving box sits at equal distance between its two neighbours,
 * or repeats the gap already used between a neighbour and the next box over.
 * Only boxes sharing a row (column) with the moving box count as neighbours.
 */
function spacingSnap(
  rect: Rect,
  boxes: Rect[],
  threshold: number,
  axis: 'x' | 'y',
): { delta: number; marks: SnapLine[] } | null {
  const me = spanOf(rect, axis)
  const size = me.end - me.start
  const row = boxes
    .map((b) => spanOf(b, axis))
    .filter((b) => b.crossStart < me.crossEnd && b.crossEnd > me.crossStart)
  const before = row.filter((b) => b.end <= me.start + threshold).sort((a, b) => b.end - a.end)
  const after = row.filter((b) => b.start >= me.end - threshold).sort((a, b) => a.start - b.start)
  const L = before[0]
  const R = after[0]

  const options: { start: number; gaps: [number, number][] }[] = []
  if (L && R && R.start - L.end > size) {
    const start = (L.end + R.start - size) / 2
    options.push({
      start,
      gaps: [
        [L.end, start],
        [start + size, R.start],
      ],
    })
  }
  if (L) {
    const LL = before.find((b) => b.end <= L.start)
    if (LL) {
      const g = L.start - LL.end
      if (g > 0)
        options.push({
          start: L.end + g,
          gaps: [
            [LL.end, L.start],
            [L.end, L.end + g],
          ],
        })
    }
  }
  if (R) {
    const RR = after.find((b) => b.start >= R.end)
    if (RR) {
      const g = RR.start - R.end
      if (g > 0)
        options.push({
          start: R.start - g - size,
          gaps: [
            [R.start - g, R.start],
            [R.end, RR.start],
          ],
        })
    }
  }

  let best: (typeof options)[number] | null = null
  for (const o of options) {
    const d = Math.abs(o.start - me.start)
    if (d <= threshold && (!best || d < Math.abs(best.start - me.start))) best = o
  }
  if (!best) return null
  // drawn in the lower part of the box, clear of the mid-edge resize handles
  const cross = me.crossStart + (me.crossEnd - me.crossStart) * 0.78
  return {
    delta: best.start - me.start,
    marks: best.gaps.map(([from, to]) => ({
      orientation: axis === 'x' ? 'h' : 'v',
      position: cross,
      from,
      to,
      kind: 'gap' as const,
    })),
  }
}
