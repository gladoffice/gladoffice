// SPDX-License-Identifier: Apache-2.0
/**
 * The Layers panel's tree (docs/spec/editors.md, Layers panel): the shown rows of a page,
 * revealing a selection, range selection, reordering among siblings, the rows in view and
 * the scrolls that bring a row or an element into view. Pure: the panel holds the state.
 */
import type { CanvasElement } from '../../types'

export interface LayerRow {
  el: CanvasElement
  depth: number
  /** the group holding it; null at the page's top level */
  parentId: string | null
  /** a group with children: it has a chevron */
  branch: boolean
  expanded: boolean
}

/** The shown rows, topmost first; an expanded group's children (topmost first) follow it.
 *  Collapsed groups are not walked. */
export function flattenLayers(
  elements: readonly CanvasElement[],
  expanded: ReadonlySet<string>,
): LayerRow[] {
  const rows: LayerRow[] = []
  const visit = (els: readonly CanvasElement[], depth: number, parentId: string | null) => {
    for (let i = els.length - 1; i >= 0; i--) {
      const el = els[i]!
      const branch = el.type === 'group' && el.children.length > 0
      const open = branch && expanded.has(el.id)
      rows.push({ el, depth, parentId, branch, expanded: open })
      if (open) visit((el as { children: CanvasElement[] }).children, depth + 1, el.id)
    }
  }
  visit(elements, 0, null)
  return rows
}

/** each element's group (absent at the top level) */
function parents(elements: readonly CanvasElement[]): Map<string, string> {
  const out = new Map<string, string>()
  const visit = (els: readonly CanvasElement[], parent: string | null) => {
    for (const el of els) {
      if (parent) out.set(el.id, parent)
      if (el.type === 'group') visit(el.children, el.id)
    }
  }
  visit(elements, null)
  return out
}

/** `expanded` with every group around `ids` added; the same set when none was missing */
export function reveal(
  elements: readonly CanvasElement[],
  expanded: ReadonlySet<string>,
  ids: readonly string[],
): ReadonlySet<string> {
  const parentOf = parents(elements)
  let out: Set<string> | null = null
  for (const id of ids) {
    for (let p = parentOf.get(id); p; p = parentOf.get(p)) {
      if ((out ?? expanded).has(p)) continue
      out ??= new Set(expanded)
      out.add(p)
    }
  }
  return out ?? expanded
}

/** the shown rows from `anchor` to `id`, in row order; `id` alone when the anchor is not shown */
export function rangeIds(rows: readonly LayerRow[], anchor: string, id: string): string[] {
  const a = rows.findIndex((r) => r.el.id === anchor)
  const b = rows.findIndex((r) => r.el.id === id)
  if (a < 0 || b < 0) return [id]
  return rows.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => r.el.id)
}

/**
 * A parent's children (`siblings`, stored bottom first) with `moving` placed just above or
 * below the row `target` as the panel shows them (topmost first). Unchanged when the target
 * is not a sibling or is itself moving.
 */
export function moveAmongSiblings(
  siblings: readonly string[],
  moving: readonly string[],
  target: string,
  place: 'above' | 'below',
): string[] {
  const set = new Set(moving)
  if (set.has(target) || !siblings.includes(target)) return [...siblings]
  const shown = [...siblings].reverse()
  const rest = shown.filter((id) => !set.has(id))
  const moved = shown.filter((id) => set.has(id))
  rest.splice(rest.indexOf(target) + (place === 'below' ? 1 : 0), 0, ...moved)
  return rest.reverse()
}

/** the rows to draw: those in view and `overscan` on each side ([start, end)) */
export function visibleWindow(
  scrollTop: number,
  viewHeight: number,
  rowHeight: number,
  count: number,
  overscan = 8,
): { start: number; end: number } {
  if (!count) return { start: 0, end: 0 }
  const first = Math.floor(Math.max(0, scrollTop) / rowHeight)
  const last = Math.ceil((Math.max(0, scrollTop) + viewHeight) / rowHeight)
  return {
    start: Math.max(0, Math.min(count, first - overscan)),
    end: Math.min(count, last + overscan),
  }
}

/** the scroll that centres row `index`, or null when it is already fully in view */
export function scrollToShow(
  index: number,
  rowHeight: number,
  scrollTop: number,
  viewHeight: number,
): number | null {
  const top = index * rowHeight
  if (top >= scrollTop && top + rowHeight <= scrollTop + viewHeight) return null
  return Math.max(0, top - (viewHeight - rowHeight) / 2)
}

interface Box {
  x: number
  y: number
  width: number
  height: number
}

/**
 * The canvas pan that shows `box` (page px) at `zoom`, or null when it is in view (inside a
 * `margin` of screen px). Each axis out of view centres the box, or shows its start when it
 * is larger than the view; an axis in view keeps its pan.
 */
export function panToShow(
  box: Box,
  zoom: number,
  pan: { x: number; y: number },
  view: { width: number; height: number },
  margin = 48,
): { x: number; y: number } | null {
  const axis = (start: number, size: number, p: number, viewSize: number): number => {
    const a = p + start * zoom
    const b = a + size * zoom
    if (a >= margin && b <= viewSize - margin) return p
    if (size * zoom > viewSize - margin * 2) return margin - start * zoom
    return viewSize / 2 - (start + size / 2) * zoom
  }
  const x = axis(box.x, box.width, pan.x, view.width)
  const y = axis(box.y, box.height, pan.y, view.height)
  return x === pan.x && y === pan.y ? null : { x, y }
}
