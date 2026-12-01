// SPDX-License-Identifier: Apache-2.0
// sortRange over rows with formulas (docs/spec/ai.md, Sheet ops): a formula whose
// references stay in its own row (a row total =SUM(B2:D2)) moves with its row and is
// shifted as Excel shifts it; one that refers to another row of the sorted block is refused.
import type { CellScalar, CellState } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import {
  columnIndex,
  formatAddress,
  parseRange,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import { offsetFormulaRefs } from '@gladoffice/xlsx-gateway/domain/formula-shift'
import { computeSortedRowOrder } from '@gladoffice/xlsx-gateway/domain/sort-range'
import { sortKeyError, sortKeyOffsets, sortKeys } from '@gladoffice/xlsx-gateway/domain/sort-keys'

interface SortOp {
  range: string
  byColumn: string
  order: 'asc' | 'desc'
  thenBy?: readonly { column: string; order: 'asc' | 'desc' }[]
  hasHeader?: boolean
}

type SortWrite = { address: string; value: CellScalar } | { address: string; formula: string }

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
 * The cell writes of a sort over a block with formulas: values and formulas move with
 * their rows, formulas shifted by the rows they move. `keyOf` gives a formula cell's
 * computed value for the sort key. Throws an Error naming the first formula that refers
 * to another row.
 */
export function sortWithFormulas(
  op: SortOp,
  sheetName: string,
  readCell: (address: string) => CellState,
  keyOf: (address: string) => CellScalar,
): SortWrite[] {
  const bounds = parseRange(op.range)
  const keys = sortKeys(op)
  const keyError = sortKeyError(keys, op.range)
  if (keyError) throw new Error(keyError)
  const keyColumns = new Set(keys.map((key) => columnIndex(key.column)))
  const first = bounds.startRow + (op.hasHeader ? 1 : 0)
  if (first >= bounds.endRow) throw new Error('The sort range needs at least two data rows.')
  const rows: { cells: CellState[]; values: CellScalar[] }[] = []
  for (let row = first; row <= bounds.endRow; row += 1) {
    const cells: CellState[] = []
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
      cells.push(cell)
      values.push(
        keyColumns.has(column)
          ? cell.formula
            ? keyOf(address)
            : cell.rawValue !== undefined
              ? cell.rawValue
              : cell.value
          : null,
      )
    }
    rows.push({ cells, values })
  }
  const [primary, ...thenBy] = sortKeyOffsets(keys, bounds.startColumn)
  const order = computeSortedRowOrder(
    rows.map((r) => r.values),
    primary!.offset,
    primary!.ascending,
    thenBy,
  )
  const writes: SortWrite[] = []
  order.forEach((source, offset) => {
    if (source === offset) return
    const target = first + offset
    rows[source]!.cells.forEach((cell, c) => {
      const address = formatAddress(target, bounds.startColumn + c)
      if (cell.formula) {
        const f = cell.formula.startsWith('=') ? cell.formula : `=${cell.formula}`
        writes.push({ address, formula: offsetFormulaRefs(f, offset - source, 0) })
      } else {
        writes.push({ address, value: cell.rawValue !== undefined ? cell.rawValue : cell.value })
      }
    })
  })
  return writes
}
