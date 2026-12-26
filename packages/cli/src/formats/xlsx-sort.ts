// SPDX-License-Identifier: Apache-2.0
// sortRange (docs/spec/sheets-agent.md, Editor operations): the order of the rows, and the workbook
// after it. The save moves the file's own cells (`sort-rows`), as it does for the grid's Sort, so
// formats and notes go with them. A formula whose references stay in its own row (a row total
// =SUM(B2:D2)) is shifted as Excel shifts it; one that refers to another row of the sorted block
// is refused.
import type {
  CellChange,
  CellScalar,
  CellState,
  ChangePlan,
  WorkbookSnapshot,
} from '@gladoffice/xlsx-gateway/domain/workbook.types'
import {
  columnIndex,
  formatAddress,
  parseRange,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import { computeSortedRowOrder } from '@gladoffice/xlsx-gateway/domain/sort-range'
import { offsetFormula } from '@gladoffice/xlsx-gateway/glad/move-references'
import type { CellMoveOp } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { sortKeyError, sortKeyOffsets, sortKeys } from '@gladoffice/xlsx-gateway/glad/sort-keys'

export type SortRows = Extract<CellMoveOp, { kind: 'sort-rows' }>

interface SortOp {
  range: string
  byColumn: string
  order: 'asc' | 'desc'
  thenBy?: readonly { column: string; order: 'asc' | 'desc' }[]
  hasHeader?: boolean
}

// string literals are skipped; a ref is [sheet!]$A$1[:$B$2] or a whole-row span [sheet!]2:3
const STRING_RE = /"(?:[^"]|"")*"/g
const REF_RE =
  /(?<![A-Za-z0-9_.$!:])(?:('(?:[^']|'')+'|[A-Za-z_][A-Za-z0-9_.]*)!)?(?:\$?[A-Z]{1,3}(\$?)(\d+)(?::\$?[A-Z]{1,3}(\$?)(\d+))?|(\$?)(\d+):(\$?)(\d+))(?![A-Za-z0-9_(:])/gi

/**
 * Why a formula in row `row` (0-based) cannot move with its row, or undefined when it
 * can: every reference to a row of the sorted block is relative and in its own row,
 * and references to other sheets name a fixed row.
 */
function crossRowReason(
  formula: string,
  row: number,
  sheetName: string,
  dataRows: [number, number],
): string | undefined {
  const text = formula.replace(STRING_RE, '""')
  for (const m of text.matchAll(REF_RE)) {
    const prefix = m[1]?.replace(/^'|'$/g, '').replace(/''/g, "'")
    const other = prefix !== undefined && prefix.toLowerCase() !== sheetName.toLowerCase()
    const parts: [string, string][] = []
    if (m[3] !== undefined) {
      parts.push([m[2] ?? '', m[3]])
      if (m[5] !== undefined) parts.push([m[4] ?? '', m[5]])
    } else {
      parts.push([m[6] ?? '', m[7]!], [m[8] ?? '', m[9]!])
    }
    for (const [abs, digits] of parts) {
      const at = Number(digits) - 1
      if (abs === '$') {
        if (!other && at >= dataRows[0] && at <= dataRows[1]) {
          return `${m[0]} pins a row of the sorted block`
        }
        continue
      }
      if (other) return `${m[0]} follows a row of another sheet`
      if (at !== row) return `${m[0]} refers to another row`
    }
  }
  return undefined
}

/**
 * The rows of the block in their new order. `keyOf` gives a formula cell's computed value for the
 * sort key. Throws an Error naming the first formula that refers to another row.
 */
export function sortedRows(
  op: SortOp,
  sheetName: string,
  readCell: (address: string) => CellState,
  keyOf: (address: string) => CellScalar,
): SortRows {
  const bounds = parseRange(op.range)
  const keys = sortKeys(op)
  const keyError = sortKeyError(keys, op.range)
  if (keyError) throw new Error(keyError)
  const keyColumns = new Set(keys.map((key) => columnIndex(key.column)))
  const first = bounds.startRow + (op.hasHeader ? 1 : 0)
  if (first >= bounds.endRow) throw new Error('The sort range needs at least two data rows.')
  const rows: CellScalar[][] = []
  for (let row = first; row <= bounds.endRow; row += 1) {
    const values: CellScalar[] = []
    for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
      const address = formatAddress(row, column)
      const cell = readCell(address)
      if (cell.formula) {
        const why = crossRowReason(cell.formula, row, sheetName, [first, bounds.endRow])
        if (why) {
          throw new Error(
            `The formula at ${address} (${cell.formula}) cannot move with its row: ${why}. Sort the values only, or convert the formulas to values first.`,
          )
        }
      }
      values.push(!keyColumns.has(column) ? null : cell.formula ? keyOf(address) : cell.value)
    }
    rows.push(values)
  }
  const [primary, ...thenBy] = sortKeyOffsets(keys, bounds.startColumn)
  const order = computeSortedRowOrder(rows, primary!.offset, primary!.ascending, thenBy)
  return {
    kind: 'sort-rows',
    area: { ...bounds, startRow: first },
    rows: order.map((source) => first + source),
  }
}

/** A sortRange of the batch with the rows it took. */
export type SortedOp = { op: string; sheetId: string; __sorted: SortRows }
export const isSorted = (op: object): op is SortedOp => '__sorted' in op

/** The sort on a workbook as the save makes it in the file: whole cells, formulas shifted. */
export function sortPlan(snapshot: WorkbookSnapshot, op: SortedOp): ChangePlan {
  const { sheetId } = op
  const { area, rows } = op.__sorted
  const cells = snapshot.sheets.find(({ id }) => id === sheetId)?.cells ?? {}
  const cellChanges: CellChange[] = []
  rows.forEach((from, index) => {
    const row = area.startRow + index
    if (from === row) return
    for (let column = area.startColumn; column <= area.endColumn; column += 1) {
      const address = formatAddress(row, column)
      const before = cells[address] ?? { value: null }
      const cell = cells[formatAddress(from, column)] ?? { value: null }
      const after = cell.formula
        ? { ...cell, formula: offsetFormula(cell.formula, row - from, 0) }
        : cell
      cellChanges.push({ sheetId, address, before, after })
    }
  })
  return {
    transactionId: `gladoffice-sort-${snapshot.revision}`,
    baseRevision: snapshot.revision,
    cellChanges,
    sheetRenames: [],
    // keeps its place among the row and column ops of the save
    structuralChanges: cellChanges.length ? [{ op: op as never, label: '' }] : [],
    formatChanges: [],
    warnings: [],
  }
}
