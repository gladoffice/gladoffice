// SPDX-License-Identifier: Apache-2.0
// Drag to reorder in auto layout (docs/spec/editors.md, Auto layout and breakpoints ›
// Drag to reorder): where a dragged child lands among its laid-out siblings, and the
// insertion line that shows it. Pure: boxes and a point in, an index and a segment out.
import type { AutoLayout } from '../../types'

export interface FlowBox {
  id: string
  x: number
  y: number
  width: number
  height: number
}

/** the parent's flow as laid out at the previewed width (page px) */
export interface FlowSpec {
  direction: AutoLayout['direction']
  wrap?: boolean
  rtl?: boolean
  gap: number
  /** the parent's content box: its box less its padding */
  content: { x: number; y: number; width: number; height: number }
}

export interface FlowLine {
  x1: number
  y1: number
  x2: number
  y2: number
}

interface DropTarget {
  /** the place among the children that are not dragged */
  index: number
  line: FlowLine
}

const right = (b: FlowBox) => b.x + b.width
const bottom = (b: FlowBox) => b.y + b.height
const cx = (b: FlowBox) => b.x + b.width / 2
const cy = (b: FlowBox) => b.y + b.height / 2

/** a row's children cut into the lines they wrap onto (a child below the line starts one) */
function linesOf(boxes: FlowBox[]): FlowBox[][] {
  const lines: FlowBox[][] = []
  let bot = -Infinity
  for (const b of boxes) {
    const line = lines[lines.length - 1]
    if (!line || b.y >= bot - 0.5) {
      lines.push([b])
      bot = bottom(b)
    } else {
      line.push(b)
      bot = Math.max(bot, bottom(b))
    }
  }
  return lines
}

/**
 * Where a child dragged to `p` lands: `children` are its flow siblings as drawn, in flow
 * order (those hidden or absolute there left out by the caller); `dragged` is skipped.
 */
export function dropTarget(
  children: FlowBox[],
  spec: FlowSpec,
  p: { x: number; y: number },
  dragged?: string,
): DropTarget {
  const kids = children.filter((b) => b.id !== dragged)
  const half = Math.max(2, spec.gap / 2)
  const c = spec.content
  if (spec.direction === 'column') {
    const index = kids.filter((b) => cy(b) < p.y).length
    const prev = kids[index - 1]
    const next = kids[index]
    const y =
      prev && next
        ? (bottom(prev) + next.y) / 2
        : next
          ? next.y - half
          : prev
            ? bottom(prev) + half
            : c.y
    return { index, line: { x1: c.x, y1: y, x2: c.x + c.width, y2: y } }
  }
  if (!kids.length) {
    const x = spec.rtl ? c.x + c.width : c.x
    return { index: 0, line: { x1: x, y1: c.y, x2: x, y2: c.y + c.height } }
  }
  const lines = spec.wrap ? linesOf(kids) : [kids]
  // the line under the pointer, else the nearest one above or below it
  const span = (l: FlowBox[]) => ({
    top: Math.min(...l.map((b) => b.y)),
    bot: Math.max(...l.map(bottom)),
  })
  let li = 0
  let best = Infinity
  lines.forEach((l, i) => {
    const s = span(l)
    const d = p.y < s.top ? s.top - p.y : p.y > s.bot ? p.y - s.bot : 0
    if (d < best) {
      best = d
      li = i
    }
  })
  const line = lines[li]!
  const before = lines.slice(0, li).reduce((n, l) => n + l.length, 0)
  const local = line.filter((b) => (spec.rtl ? cx(b) > p.x : cx(b) < p.x)).length
  const prev = line[local - 1]
  const next = line[local]
  let x: number
  if (spec.rtl)
    x = prev && next ? (prev.x + right(next)) / 2 : next ? right(next) + half : prev!.x - half
  else x = prev && next ? (right(prev) + next.x) / 2 : next ? next.x - half : right(prev!) + half
  const s = span(line)
  return { index: before + local, line: { x1: x, y1: s.top, x2: x, y2: s.bot } }
}

/** a point inside a box (page px) */
export const inside = (
  b: { x: number; y: number; width: number; height: number },
  p: { x: number; y: number },
) => p.x >= b.x && p.x <= b.x + b.width && p.y >= b.y && p.y <= b.y + b.height
