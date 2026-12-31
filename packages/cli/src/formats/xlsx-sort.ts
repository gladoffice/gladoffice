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
  StructuralChange,
  WorkbookSnapshot,
} from '@gladoffice/xlsx-gateway/domain/workbook.types'
import {
  columnIndex,
  formatAddress,
  parseAddress,
  parseRange,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import { areasOverlap } from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import { computeSortedRowOrder } from '@gladoffice/xlsx-gateway/domain/sort-range'
import { findSheet } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import { moveOf } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import {
  cellMover,
  moveFormula,
  offsetFormula,
} from '@gladoffice/xlsx-gateway/glad/move-references'
import type { Growth } from '@gladoffice/xlsx-gateway/glad/grow-references'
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
  excluded: ReadonlySet<number>,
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
  const positions: number[] = []
  const sources: number[] = []
  for (let row = first; row <= bounds.endRow; row += 1) {
    sources.push(row)
    if (excluded.has(row)) continue
    positions.push(row)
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
  order.forEach((source, target) => {
    sources[positions[target]! - first] = positions[source]!
  })
  return {
    kind: 'sort-rows',
    area: { ...bounds, startRow: first },
    rows: sources,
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

/** What addTableRow at the end of a table does to the references that read its whole columns. */
export type GrownOp = { op: string; sheetId: string; __index: number; __grow: Growth }
export const isGrown = (op: object): op is GrownOp => '__grow' in op

export function growPlan(snapshot: WorkbookSnapshot, op: GrownOp): ChangePlan {
  const move = moveOf(op.__grow, findSheet(snapshot, op.sheetId).name)!
  const cellChanges = snapshot.sheets.flatMap((sheet) =>
    Object.entries(sheet.cells).flatMap(([address, before]): CellChange[] => {
      const formula = before.formula && moveFormula(before.formula, sheet.name, move)
      if (!formula || formula === before.formula) return []
      return [{ sheetId: sheet.id, address, before, after: { ...before, formula } }]
    }),
  )
  return {
    transactionId: `gladoffice-grow-${snapshot.revision}`,
    baseRevision: snapshot.revision,
    cellChanges,
    sheetRenames: [],
    structuralChanges: [{ op: op as never, label: '' }],
    formatChanges: [],
    warnings: [],
  }
}

type BlockMove = {
  sheetId: string
  sourceSheetId?: string | undefined
  __move: Extract<CellMoveOp, { kind: 'move-range' }>
}
export const isMoved = (op: object): op is BlockMove => '__move' in op

export function movePlan(snapshot: WorkbookSnapshot, op: BlockMove, cellsOnly = false): ChangePlan {
  const source = findSheet(snapshot, op.sourceSheetId ?? op.sheetId)
  const target = findSheet(snapshot, op.sheetId)
  const move = moveOf({ ...op.__move, toSheet: target.name }, source.name)!
  const { from, to: destination } = op.__move
  const structuralChanges: StructuralChange[] = [
    { op: op as never, label: `Move ${source.name} to ${target.name}` },
  ]
  const carried: StructuralChange[] = []
  const cleared: CellChange[] = []
  const placed: CellChange[] = []
  for (const sheet of snapshot.sheets) {
    for (const range of cellsOnly ? [] : (sheet.merges ?? [])) {
      const area = parseRange(range)
      // A source merge leaves before the overlapping destination is overwritten.
      const moving = sheet === source && areasOverlap(area, from)
      if (!moving && (sheet !== target || !areasOverlap(area, destination))) continue
      const block = moving ? from : destination
      if (
        area.startRow < block.startRow ||
        area.endRow > block.endRow ||
        area.startColumn < block.startColumn ||
        area.endColumn > block.endColumn
      ) {
        throw new Error(
          `The ${moving ? 'source' : 'target'} splits merged range ${sheet.name}!${range}. Include the whole merge or unmerge it first.`,
        )
      }
      structuralChanges.push({
        op: { op: 'unmerge_cells', sheetId: sheet.id, range },
        label: `Unmerge ${sheet.name}!${range}`,
      })
      if (moving) {
        const shifted = offsetFormula(
          range,
          destination.startRow - from.startRow,
          destination.startColumn - from.startColumn,
        )
        carried.push({
          op: { op: 'merge_cells', sheetId: target.id, range: shifted },
          label: `Merge ${target.name}!${shifted}`,
        })
      }
    }
    const go = cellMover(sheet.name, move)
    for (const [address, before] of Object.entries(sheet.cells)) {
      const { row, column } = parseAddress(address)
      const to = go(row, column)
      const stays = to && to.sheet === sheet.name && row === to.row && column === to.column
      if (!stays) cleared.push({ sheetId: sheet.id, address, before, after: { value: null } })
      if (!to) continue
      const formula = before.formula && moveFormula(before.formula, sheet.name, move, to.sheet)
      if (stays && formula === before.formula) continue
      const dest = to.sheet === sheet.name ? sheet : target
      const at = formatAddress(to.row, to.column)
      placed.push({
        sheetId: dest.id,
        address: at,
        before: dest.cells[at] ?? { value: null },
        after: formula ? { ...before, formula } : before,
      })
    }
  }
  return {
    transactionId: `gladoffice-move-${snapshot.revision}`,
    baseRevision: snapshot.revision,
    cellChanges: cleared.concat(placed),
    sheetRenames: [],
    structuralChanges: structuralChanges.concat(carried),
    formatChanges: [],
    warnings: [],
  }
}
