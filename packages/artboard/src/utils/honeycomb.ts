// SPDX-License-Identifier: Apache-2.0
/**
 * Honeycomb (docs/spec/agent-editors.md, Layout helper; stylepick.md, The Honeycomb layout):
 * elements placed as a hive of the library's flat-topped hexagon, rows of `columns` cells,
 * every second cell of a row half a row lower so the rows interlock. Shared by the `arrange`
 * op and the Position menu's Honeycomb button; the CSS export lays a hive out again
 * (export/html/hive.ts).
 */
import type { CanvasElement, GroupElement, Page } from '../types'
import { groupElements } from './arrange'
import { elementAabb, unionRects } from './geometry'
import { groupDepth, MAX_GROUP_DEPTH } from './group-depth'

/** a flat-topped hexagon's height over its width (the `hexagon` shape in a square box) */
export const HEX_RATIO = Math.sqrt(3) / 2
/** px between neighbouring edges when none is given */
export const HIVE_GAP = 8
export const HIVE_MAX_COLUMNS = 24

export interface HiveBox {
  x: number
  y: number
  width: number
  /** when given, the cells fit it too */
  height?: number
}

export interface HiveCell {
  x: number
  y: number
  /** the square box the hexagon is drawn in */
  size: number
}

const r2 = (n: number) => Math.round(n * 100) / 100

/**
 * Column pitch and row pitch of a hive in units of the cell size `w`, plus the gap's part:
 * a cell's right neighbour is ¾ w + gap·√3/2 along and half a row down, the cell below it
 * a hexagon's height plus the gap.
 */
export function hivePitch(size: number, gap: number): { dx: number; dy: number } {
  return { dx: 0.75 * size + gap * HEX_RATIO, dy: HEX_RATIO * size + gap }
}

/** a picture or a plain shape: a hive cuts it to its cell's hexagon; anything else keeps its size */
export const isHiveTile = (el: CanvasElement): boolean =>
  el.type === 'image' || (el.type === 'shape' && !el.path)

/** the cell size that fits `n` cells in `columns` into the box; below 1 when they cannot fit */
function fitSize(n: number, C: number, gap: number, box: HiveBox): number {
  const R = Math.ceil(n / C)
  // the lower half row reaches past the last row only when that row has a second cell
  const half = C > 1 && n - (R - 1) * C >= 2 ? 0.5 : 0
  // the width: (C - 1) pitches and one cell
  let size = (box.width - (C - 1) * gap * HEX_RATIO) / (0.75 * (C - 1) + 1)
  if (box.height !== undefined) {
    // the height: (R - 1) rows, half a row for the last row's lower cells, and one cell
    const rows = R - 1 + half
    size = Math.min(size, (box.height - rows * gap) / (rows * HEX_RATIO + 1))
  }
  return size
}

const columnsOf = (n: number, columns: number) => Math.max(1, Math.min(n, Math.round(columns)))

/** the square cells of `n` elements in a hive of `columns`, filling the box from its top left */
export function hiveCells(n: number, columns: number, gap: number, box: HiveBox): HiveCell[] {
  const C = columnsOf(n, columns)
  const size = Math.max(1, fitSize(n, C, gap, box))
  const { dx, dy } = hivePitch(size, gap)
  return Array.from({ length: n }, (_, i) => {
    const c = i % C
    const r = Math.floor(i / C)
    return {
      x: r2(box.x + c * dx),
      y: r2(box.y + r * dy + (c % 2) * (dy / 2)),
      size: r2(size),
    }
  })
}

/**
 * Element ids in reading order: rows top to bottom, each left to right. Elements whose tops
 * are within half the smallest height of the row's first one share its row.
 */
export function readingOrder(els: readonly CanvasElement[]): string[] {
  const tol = Math.min(...els.map((e) => e.height)) / 2
  const rows: CanvasElement[][] = []
  for (const el of [...els].sort((a, b) => a.y - b.y)) {
    const row = rows.at(-1)
    if (row && el.y - row[0]!.y < tol) row.push(el)
    else rows.push([el])
  }
  return rows.flatMap((r) => r.sort((a, b) => a.x - b.x).map((e) => e.id))
}

/** a picture is cut to the hexagon, a plain shape becomes one; anything else keeps its shape */
function intoCell(el: CanvasElement, cell: HiveCell): void {
  el.rotation = 0
  if (isHiveTile(el)) {
    el.x = cell.x
    el.y = cell.y
    el.width = cell.size
    el.height = cell.size
    if (el.type === 'image') el.mask = 'hexagon'
    else if (el.type === 'shape') el.shapeId = 'hexagon'
    return
  }
  el.x = r2(cell.x + (cell.size - el.width) / 2)
  el.y = r2(cell.y + (cell.size - el.height) / 2)
}

/**
 * Place the top-level elements `ids` (two or more, in reading order) as a hive in `box`
 * (default the box around them) and group them as one hive group `groupId`, its children
 * in that order. Returns the group, or null when fewer than two distinct elements are
 * top-level elements of the page, or when cells of at least 1 px do not fit in the box.
 */
export function arrangeHoneycomb(
  page: Page,
  ids: string[],
  opts: { columns?: number; gap?: number; box?: HiveBox },
  groupId: string,
): GroupElement | null {
  const order = [...new Set(ids)]
  const top = new Map(page.elements.map((e) => [e.id, e]))
  const els = order.map((id) => top.get(id)).filter((e): e is CanvasElement => !!e)
  if (els.length < 2 || els.length !== order.length) return null
  // checked before anything moves: grouping must not fail half way
  if (els.some((e) => groupDepth(e) >= MAX_GROUP_DEPTH)) return null
  const around = unionRects(els.map(elementAabb))
  const box = opts.box ?? { x: around.x, y: around.y, width: around.width }
  const columns = Math.min(
    HIVE_MAX_COLUMNS,
    els.length,
    Math.max(1, Math.round(opts.columns ?? Math.ceil(Math.sqrt(els.length)))),
  )
  const gap = Math.max(0, opts.gap ?? HIVE_GAP)
  // a gap too wide for the box: nothing moves, rather than 1 px cells past its edge
  if (fitSize(els.length, columnsOf(els.length, columns), gap, box) < 1) return null
  const cells = hiveCells(els.length, columns, gap, box)
  els.forEach((el, i) => intoCell(el, cells[i]!))
  if (!groupElements(page, order, groupId)) return null
  const group = page.elements.find((e): e is GroupElement => e.id === groupId)!
  const byId = new Map(group.children.map((c) => [c.id, c]))
  group.children = order.map((id) => byId.get(id)!)
  group.honeycomb = { columns, gap }
  return group
}
