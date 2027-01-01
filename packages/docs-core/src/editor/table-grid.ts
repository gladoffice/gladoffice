// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { Node as PmNode } from '@tiptap/pm/model'
import type { Transaction } from '@tiptap/pm/state'
import { TableMap, addColSpan, rowIsHeader, tableNodeTypes, type Rect } from '@tiptap/pm/tables'
import { firstParaFormatIn, serializeMarks } from './caret-marks'

/**
 * A table's grid: ranges of cells, column widths, and new rows and columns. The editor's own
 * commands open with it; the table ops of the AI, which use it too, load on use
 * (docs/spec/quality.md, Budgets).
 */

export interface CellRange {
  row: number
  col: number
  rowEnd?: number
  colEnd?: number
}

/** Word's default body width (Letter, 1in margins); only used for tables without any width */
export const DEFAULT_BODY_TWIPS = 9360

export const isInt = (v: unknown): v is number => Number.isInteger(v) && Number(v) >= 0

export function checkRange(value: unknown, where: string, key: string): string | null {
  if (!value || typeof value !== 'object')
    return `${where}: ${key} must be { row, col, rowEnd?, colEnd? }`
  const r = value as Record<string, unknown>
  for (const k of ['row', 'col']) {
    if (!isInt(r[k])) return `${where}: ${key}.${k} must be a non-negative integer (0-based)`
  }
  for (const k of ['rowEnd', 'colEnd']) {
    if (r[k] !== undefined && !isInt(r[k])) {
      return `${where}: ${key}.${k} must be a non-negative integer (0-based)`
    }
  }
  if (r.rowEnd !== undefined && Number(r.rowEnd) < Number(r.row)) {
    return `${where}: ${key}.rowEnd must be >= row`
  }
  if (r.colEnd !== undefined && Number(r.colEnd) < Number(r.col)) {
    return `${where}: ${key}.colEnd must be >= col`
  }
  return null
}

export function rectOf(range: CellRange | undefined, map: TableMap, op: string): Rect {
  if (!range) return { left: 0, top: 0, right: map.width, bottom: map.height }
  const top = range.row
  const left = range.col
  const bottom = (range.rowEnd ?? range.row) + 1
  const right = (range.colEnd ?? range.col) + 1
  if (bottom > map.height) {
    throw new Error(`${op}: row ${bottom - 1} out of range (0-${map.height - 1})`)
  }
  if (right > map.width) {
    throw new Error(`${op}: col ${right - 1} out of range (0-${map.width - 1})`)
  }
  return { left, top, right, bottom }
}

/** cell positions (relative to the table start) covering a rect, each once */
export function cellsInRect(map: TableMap, rect: Rect): number[] {
  const seen = new Set<number>()
  for (let row = rect.top; row < rect.bottom; row++) {
    for (let col = rect.left; col < rect.right; col++) {
      seen.add(map.map[row * map.width + col]!)
    }
  }
  return [...seen]
}

/** px per grid column when the table carries absolute widths */
export function columnWidthsPx(table: PmNode, map: TableMap): number[] | null {
  const widths: number[] = []
  const first = table.firstChild
  if (!first) return null
  for (let i = 0; i < first.childCount; i++) {
    const cw = first.child(i).attrs.colwidth as number[] | null
    if (!cw?.length) return null
    widths.push(...cw)
  }
  if (widths.length !== map.width || widths.some((w) => !(w > 0))) return null
  return widths
}

/**
 * Re-derive every cell's colwidth and the table's width attrs from one widths
 * array (px per grid column). `widths === null` keeps the table percentage
 * based: cells lose their px widths and colWidthsPct is renormalized.
 */
export function reflowColumns(
  tr: Transaction,
  tablePos: number,
  widths: number[] | null,
  pct: number[],
): void {
  const table = tr.doc.nodeAt(tablePos)!
  const map = TableMap.get(table)
  const start = tablePos + 1
  const seen = new Set<number>()
  for (let i = 0; i < map.map.length; i++) {
    const pos = map.map[i]!
    if (seen.has(pos)) continue
    seen.add(pos)
    const cell = table.nodeAt(pos)!
    const rect = map.findCell(pos)
    const colwidth = widths ? widths.slice(rect.left, rect.right) : null
    if (JSON.stringify(colwidth) === JSON.stringify(cell.attrs.colwidth)) continue
    tr.setNodeMarkup(start + pos, undefined, { ...cell.attrs, colwidth })
  }
  const total = pct.reduce((s, p) => s + p, 0) || 1
  tr.setNodeMarkup(tablePos, undefined, {
    ...table.attrs,
    colWidthsPct: pct.map((p) => (p / total) * 100),
    widthPx:
      widths && table.attrs.widthPx != null
        ? widths.reduce((s, w) => s + w, 0)
        : table.attrs.widthPx,
  })
}

export function pctOf(table: PmNode, map: TableMap, widths: number[] | null): number[] {
  if (widths) {
    const total = widths.reduce((s, w) => s + w, 0) || 1
    return widths.map((w) => (w / total) * 100)
  }
  const pct = table.attrs.colWidthsPct as number[] | null
  return pct?.length === map.width
    ? [...pct]
    : Array.from({ length: map.width }, () => 100 / map.width)
}

/** prosemirror-tables' addColumn maps through the whole transaction; this one only through its own steps */
function insertColumnAt(tr: Transaction, tablePos: number, col: number): void {
  const table = tr.doc.nodeAt(tablePos)!
  const map = TableMap.get(table)
  const start = tablePos + 1
  const mapStart = tr.mapping.maps.length
  const refColumn = col > 0 ? -1 : 0
  const cellType = tableNodeTypes(table.type.schema).cell
  for (let row = 0; row < map.height; row++) {
    const index = row * map.width + col
    if (col > 0 && col < map.width && map.map[index - 1] === map.map[index]) {
      const pos = map.map[index]!
      const cell = table.nodeAt(pos)!
      tr.setNodeMarkup(
        tr.mapping.slice(mapStart).map(start + pos),
        undefined,
        addColSpan(cell.attrs as Parameters<typeof addColSpan>[0], col - map.colCount(pos)),
      )
      row += Number(cell.attrs.rowspan) - 1
    } else {
      const refPos = map.map[index + refColumn]
      const type = refPos === undefined ? cellType : table.nodeAt(refPos)!.type
      const pos = map.positionAt(row, col, table)
      tr.insert(tr.mapping.slice(mapStart).map(start + pos), type.createAndFill()!)
    }
  }
}

/** prosemirror-tables' addRow, but positions are read from the current doc, not mapped through earlier batch steps */
function insertRowAt(tr: Transaction, tablePos: number, row: number): void {
  const table = tr.doc.nodeAt(tablePos)!
  const map = TableMap.get(table)
  const start = tablePos + 1
  let rowPos = start
  for (let i = 0; i < row; i++) rowPos += table.child(i).nodeSize
  const cells: PmNode[] = []
  let refRow: number | null = row > 0 ? -1 : 0
  if (rowIsHeader(map, table, row + refRow)) refRow = row === 0 || row === map.height ? null : 0
  const types = tableNodeTypes(table.type.schema)
  for (let col = 0; col < map.width; col++) {
    const index = map.width * row + col
    if (row > 0 && row < map.height && map.map[index] === map.map[index - map.width]) {
      const pos = map.map[index]!
      const attrs = table.nodeAt(pos)!.attrs
      tr.setNodeMarkup(start + pos, undefined, { ...attrs, rowspan: Number(attrs.rowspan) + 1 })
      col += Number(attrs.colspan) - 1
    } else {
      const ref = refRow === null ? undefined : map.map[index + refRow * map.width]
      const type = ref === undefined ? types.cell : table.nodeAt(ref)!.type
      cells.push(type.createAndFill()!)
    }
  }
  if (cells.length === 0) {
    throw new Error(
      `insertTableRow: every column at row ${row} is covered by vertically merged cells, so no new cell can be placed there; insert outside the merged rows or splitTableCell first`,
    )
  }
  tr.insert(rowPos, types.row.create(null, cells))
}

/** Rows beside row `ref` with its look, height and splitting, as in Word: the editor's and the ops' */
export function insertRows(
  tr: Transaction,
  tablePos: number,
  ref: number,
  before: boolean,
  count: number,
): void {
  const table = tr.doc.nodeAt(tablePos)!
  const map = TableMap.get(table)
  const widths = columnWidthsPx(table, map)
  const { heightTwips, heightRule, cantSplit } = table.child(ref).attrs
  const at = before ? ref : ref + 1
  for (let i = 0; i < count; i++) insertRowAt(tr, tablePos, at)
  copyCellFormatting(
    tr,
    tablePos,
    (rect) => rect.top >= at && rect.top < at + count && rect.bottom === rect.top + 1,
    (rect) => [before ? at + count : ref, rect.left],
  )
  tr.doc.nodeAt(tablePos)!.forEach((row, offset, index) => {
    if (index < at || index >= at + count) return
    const look = { heightTwips, heightRule, cantSplit, cantSplitEdited: !!cantSplit }
    tr.setNodeMarkup(tablePos + 1 + offset, undefined, { ...row.attrs, ...look })
  })
  if (widths) reflowColumns(tr, tablePos, widths, pctOf(table, map, widths))
}

/** Columns beside column `ref` with its look and width; a table now wider than the text shrinks to it */
export function insertColumns(
  tr: Transaction,
  tablePos: number,
  ref: number,
  before: boolean,
  count: number,
  maxWidthPx: number,
): void {
  const table = tr.doc.nodeAt(tablePos)!
  const map = TableMap.get(table)
  const at = before ? ref : ref + 1
  const grown = (sizes: number[]) =>
    sizes.flatMap((size, i) => (i === ref ? Array<number>(count + 1).fill(size) : size))
  const old = columnWidthsPx(table, map)
  const widths = old && grown(old)
  for (let i = 0; i < count; i++) insertColumnAt(tr, tablePos, at + i)
  copyCellFormatting(
    tr,
    tablePos,
    (rect) => rect.left >= at && rect.left < at + count && rect.right === rect.left + 1,
    (rect) => [rect.top, before ? at + count : ref],
  )
  const total = widths?.reduce((sum, w) => sum + w, 0) ?? 0
  const fitted = total > maxWidthPx ? widths!.map((w) => (w * maxWidthPx) / total) : widths
  reflowColumns(tr, tablePos, fitted, grown(pctOf(table, map, old)))
}

const COPIED_CELL_ATTRS = [
  'fill',
  'borders',
  'vAlign',
  'cellMar',
  'styleCellMar',
  'textDirection',
  'noWrap',
  'align',
] as const

/** new rows/columns look like the neighbouring cell and are written in its format, like Word */
function copyCellFormatting(
  tr: Transaction,
  tablePos: number,
  isNew: (rect: Rect) => boolean,
  refOf: (rect: Rect) => [number, number],
): void {
  const table = tr.doc.nodeAt(tablePos)!
  const map = TableMap.get(table)
  const seen = new Set<number>()
  for (let i = 0; i < map.map.length; i++) {
    const pos = map.map[i]!
    if (seen.has(pos)) continue
    seen.add(pos)
    const rect = map.findCell(pos)
    if (!isNew(rect)) continue
    const [refRow, refCol] = refOf(rect)
    if (refRow < 0 || refRow >= map.height || refCol < 0 || refCol >= map.width) continue
    const ref = table.nodeAt(map.map[refRow * map.width + refCol]!)!
    const cell = table.nodeAt(pos)!
    // a new cell has no raw tcPr: the copied direction / margins / noWrap only reach the file when written from the attrs
    const patch: Record<string, unknown> = { tcPrEdited: true }
    for (const k of COPIED_CELL_ATTRS) patch[k] = ref.attrs[k]
    tr.setNodeMarkup(tablePos + 1 + pos, undefined, { ...cell.attrs, ...patch })
    const [line, refLine] = [cell.firstChild, ref.firstChild]
    // beside a heading or a list item the new cell stays plain: its number or bullet is content
    if (line?.type.name !== 'docParagraph' || refLine?.type !== line.type) continue
    tr.setNodeMarkup(tablePos + 2 + pos, undefined, {
      ...line.attrs,
      ...firstParaFormatIn(ref, 0, 1),
      caretMarks: lineLook(refLine),
    })
  }
}

/** the format a line is written in: its first text that shows, else what it keeps for typing */
function lineLook(line: PmNode): string | null {
  const shown = line.children.find(
    (node) =>
      node.isText && !node.marks.some(({ type, attrs }) => type.name === 'del' || attrs.vanish),
  )
  return shown ? serializeMarks(shown.marks) : (line.attrs.caretMarks as string | null)
}
