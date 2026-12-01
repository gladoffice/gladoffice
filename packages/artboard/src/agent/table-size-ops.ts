// SPDX-License-Identifier: Apache-2.0
import { z } from 'zod'
import { OpError } from '@gladoffice/platform/op-catalog'
import type { CellBorder, TableCell, TableElement } from '../types'
import type { ArtboardDocument } from '../types'
import { spanOwner } from '../utils/table'
import { color, element, elementId, type OpRecord } from './op-common'

/**
 * Table sizes and borders of the design catalog (docs/spec/agent-editors.md, Comments,
 * generated pictures, paragraphs and table sizes): column widths and row heights, as dragging
 * a border sets them, and the borders of a cell range (`TableCell.borders`).
 */

/** the thinnest a column or row gets, px (utils/table.ts, a dragged border) */
const MIN_TRACK = 8
const track = z.number().min(MIN_TRACK).max(20000).nullable().describe('px; null keeps it')
const span = z
  .tuple([
    z.number().int().min(0).describe('0-based index'),
    z.number().int().min(0).describe('0-based index'),
  ])
  .describe('[first, last], 0-based (default all)')
const EDGES = ['all', 'outer', 'inner', 'top', 'bottom', 'left', 'right', 'diagonal'] as const

export const TABLE_SIZE_OP_SCHEMAS = {
  setTableLayout: z
    .object({
      op: z.literal('setTableLayout'),
      id: elementId,
      columnWidths: z.array(track).min(1).optional().describe('one per column'),
      rowHeights: z.array(track).min(1).optional().describe('one per row'),
    })
    .describe("Set a table's column widths and row heights; its box becomes their sum"),
  setTableBorders: z
    .object({
      op: z.literal('setTableBorders'),
      id: elementId,
      edges: z.enum(EDGES).describe('diagonal: top-left to bottom-right'),
      rows: span.optional(),
      cols: span.optional(),
      color: color.optional().describe("default the table's border colour"),
      width: z.number().min(0).max(100).optional().describe('px, 0 removes the line'),
      reset: z.boolean().optional().describe("true: back to the table's own border"),
    })
    .describe("Set the borders of a table's cell range: all, outer, inner, one side or diagonal"),
} as const

type TableSizeOp = {
  [K in keyof typeof TABLE_SIZE_OP_SCHEMAS]: z.infer<(typeof TABLE_SIZE_OP_SCHEMAS)[K]>
}[keyof typeof TABLE_SIZE_OP_SCHEMAS]

export const TABLE_SIZE_NOTES = [
  "setTableBorders writes an edge two cells share on both, so it draws as one line; the whole table's border stays updateElement borderColor and borderWidth.",
]

function table(doc: ArtboardDocument, id: string): TableElement {
  const { el } = element(doc, id)
  if (el.type !== 'table') throw new OpError(`element "${id}" is a ${el.type}, not a table`)
  return el
}

/** `list` over `count` tracks, with null keeping the old one */
function tracks(old: number[], list: (number | null)[], name: string): number[] {
  if (list.length !== old.length)
    throw new OpError(
      `${name}: give ${old.length} values for the table's ${old.length} ${name === 'columnWidths' ? 'columns' : 'rows'}`,
    )
  return old.map((w, i) => list[i] ?? w)
}

type Side = 'top' | 'right' | 'bottom' | 'left'
const FACING: Record<Side, [Side, number, number]> = {
  top: ['bottom', -1, 0],
  bottom: ['top', 1, 0],
  left: ['right', 0, -1],
  right: ['left', 0, 1],
}

function setBorders(t: TableElement, op: Extract<TableSizeOp, { op: 'setTableBorders' }>) {
  const rows = t.rows.length
  const cols = t.columns.length
  const [r0, r1] = op.rows ?? [0, rows - 1]
  const [c0, c1] = op.cols ?? [0, cols - 1]
  if (r0 > r1 || c0 > c1 || r1 >= rows || c1 >= cols)
    throw new OpError(
      `rows ${r0}-${r1} and cols ${c0}-${c1} are not a range of the ${rows}x${cols} table`,
      'out_of_range',
    )
  if (!op.reset && op.color === undefined && op.width === undefined)
    throw new OpError('give color, width or reset')
  const line: CellBorder = {
    color: op.color ?? t.borderColor,
    width: op.width ?? Math.max(1, t.borderWidth),
  }
  const write = (cell: TableCell, side: Side | 'tlToBr') => {
    if (op.reset) {
      if (cell.borders) delete cell.borders[side]
      if (cell.borders && !Object.keys(cell.borders).length) delete cell.borders
    } else cell.borders = { ...cell.borders, [side]: { ...line } }
  }
  /** a cell's side, and the side of the cell across it (a merge's owner) */
  const edge = (r: number, c: number, side: Side) => {
    const own = spanOwner(t, r, c)
    const [facing, dr, dc] = FACING[side]
    const rr = r + dr
    const cc = c + dc
    const inside = rr >= 0 && cc >= 0 && rr < rows && cc < cols
    const other = inside ? spanOwner(t, rr, cc) : null
    // an edge inside a merged cell is not drawn
    if (other && other.row === own.row && other.col === own.col) return
    write(t.rows[own.row]!.cells[own.col]!, side)
    if (other) write(t.rows[other.row]!.cells[other.col]!, facing)
  }
  const outer = op.edges === 'all' || op.edges === 'outer'
  const inner = op.edges === 'all' || op.edges === 'inner'
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++) {
      if (op.edges === 'diagonal') {
        const own = spanOwner(t, r, c)
        if (own.row === r && own.col === c) write(t.rows[r]!.cells[c]!, 'tlToBr')
        continue
      }
      const sides: Record<Side, boolean> = {
        top: r === r0 ? outer || op.edges === 'top' : inner,
        bottom: r === r1 ? outer || op.edges === 'bottom' : inner,
        left: c === c0 ? outer || op.edges === 'left' : inner,
        right: c === c1 ? outer || op.edges === 'right' : inner,
      }
      for (const side of Object.keys(sides) as Side[]) if (sides[side]) edge(r, c, side)
    }
}

export function applyTableSizeOp(doc: ArtboardDocument, op: TableSizeOp): OpRecord {
  const t = table(doc, op.id)
  if (op.op === 'setTableBorders') {
    setBorders(t, op)
    return { op: op.op, id: t.id }
  }
  if (op.columnWidths === undefined && op.rowHeights === undefined)
    throw new OpError('give columnWidths or rowHeights')
  if (op.columnWidths) t.columns = tracks(t.columns, op.columnWidths, 'columnWidths')
  if (op.rowHeights) {
    const heights = tracks(
      t.rows.map((r) => r.height),
      op.rowHeights,
      'rowHeights',
    )
    t.rows = t.rows.map((r, i) => ({ ...r, height: heights[i]! }))
  }
  // the box follows its tracks, as a dragged border makes it (utils/table.ts)
  t.width = t.columns.reduce((a, b) => a + b, 0)
  t.height = t.rows.reduce((a, r) => a + r.height, 0)
  return { op: op.op, id: t.id }
}
