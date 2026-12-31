// SPDX-License-Identifier: Apache-2.0
// The operations of ours that upstream's in-memory workbook does not know, and the names of its
// sheets as Excel compares them (domain/in-memory-workbook.ts).
import { columnIndex, formatAddress, parseRange, rangeCellCount } from '../domain/cell-address'
import { offsetFormulaRefs } from '../domain/formula-shift'
import {
  findSheet,
  replaceCell,
  replaceSheet,
  WorkbookConflictError,
} from '../domain/in-memory-workbook'
import type { CellChange, CellState, WorkbookSnapshot } from '../domain/workbook.types'
import { dedupeRows } from './dedupe'
import { copySourceOffset, copyTargetBounds } from './copy-range'
import {
  MAX_EXPANDED_CELL_OPS,
  type PrimitiveOperation,
  type StructuralOperation,
} from './workbook-dsl'

type Operation<Name extends string> = Extract<PrimitiveOperation, { op: Name }>
type OnlyOurs = Operation<'remove_duplicates' | 'text_to_columns' | 'goal_seek'>
/** The structural operations that need an imported file, upstream's three first */
const NEED_FILE = [
  'duplicate_sheet',
  'set_sheet_hidden',
  'move_sheet',
  'insert_cells',
  'delete_cells',
  'subtotal',
] as const
type NeedsFile = Operation<(typeof NEED_FILE)[number]>

export interface WorkbookOptions {
  /**
   * A rename rewrites every formula that names the sheet with it, as Excel and the grid do, so a
   * formula follows the renames made after it was entered and keeps the names it was given for any
   * made before (the CLI's batch replay).
   */
  readonly renameInFormula?: (formula: string, before: string, after: string) => string
  /** No undo: each step of a long batch would keep the cells of a large sheet once more. */
  readonly forgets?: boolean
}

/** The cell maps made for the step at hand, the only ones written into: a step may still read the
 *  map it began with, and a snapshot shares its cells with every copy of it. Copying one for each
 *  cell took minutes on a sheet of 200,000 rows. */
export type OwnCells = WeakSet<Readonly<Record<string, CellState>>>

/** A snapshot whose sheets can be replaced, over the same cell maps. */
export function copySnapshot({ sheets, ...rest }: WorkbookSnapshot): WorkbookSnapshot {
  return {
    ...structuredClone(rest),
    sheets: sheets.map(({ cells, ...sheet }) => ({ ...structuredClone(sheet), cells })),
  }
}

export const needsFile = (operation: StructuralOperation): operation is NeedsFile =>
  (NEED_FILE as readonly string[]).includes(operation.op)

/** Plans `operation` when it is ours alone, or a copy only ours can make; upstream's steps take
 *  every other one. The type names the first, as upstream's steps must still take a copy. */
export function planOurs(
  working: WorkbookSnapshot,
  operation: PrimitiveOperation,
  changes: CellChange[],
  warnings: string[],
  own: OwnCells,
): operation is OnlyOurs {
  switch (operation.op) {
    case 'text_to_columns':
    case 'goal_seek':
      throw new WorkbookConflictError(
        `${operation.op} needs an imported xlsx file — the demo workbook does not support it.`,
      )
    case 'remove_duplicates':
      removeDuplicates(working, operation, changes, warnings, own)
      return true
    case 'copy_range':
      return copyRange(working, operation, changes, own)
    default:
      return false
  }
}

function write(
  working: WorkbookSnapshot,
  sheetId: string,
  [address, before, after]: readonly [string, CellState, CellState],
  changes: CellChange[],
  own: OwnCells,
): void {
  changes.push({ sheetId, address, before, after })
  replaceCell(working, sheetId, address, after, own)
}

/// Paste Special: the snapshot holds neither formula results nor the file's cell formats, so those
/// two modes need the live editor.
function copyRange(
  working: WorkbookSnapshot,
  operation: Operation<'copy_range'>,
  changes: CellChange[],
  own: OwnCells,
): boolean {
  const { paste, transpose, filterColumn } = operation
  if (filterColumn !== undefined || (!transpose && paste !== 'formats' && paste !== 'values'))
    return false
  const target = copyTargetBounds(operation)
  // upstream's step says so
  if (rangeCellCount(target) > MAX_EXPANDED_CELL_OPS) return false
  const from = findSheet(working, operation.sourceSheetId ?? operation.sheetId)
  const to = findSheet(working, operation.sheetId)
  if (paste === 'formats')
    throw new WorkbookConflictError(
      "copy_range paste 'formats' needs a workbook opened in the editor (cell formats are not available here).",
    )
  const source = parseRange(operation.source)
  for (let row = source.startRow; paste === 'values' && row <= source.endRow; row += 1)
    for (let column = source.startColumn; column <= source.endColumn; column += 1)
      if (from.cells[formatAddress(row, column)]?.formula)
        throw new WorkbookConflictError(
          `copy_range paste 'values' cannot read the result of the formula in ${formatAddress(row, column)} here — copy with paste 'formulas', then convert_to_values on the target in a later batch.`,
        )
  if (!transpose) return false
  for (let row = source.startRow; row <= source.endRow; row += 1)
    for (let column = source.startColumn; column <= source.endColumn; column += 1) {
      const cell = from.cells[formatAddress(row, column)] ?? { value: null }
      const offset = copySourceOffset(operation, row - source.startRow, column - source.startColumn)
      const targetRow = target.startRow + offset.row
      const targetColumn = target.startColumn + offset.column
      const address = formatAddress(targetRow, targetColumn)
      const after = cell.formula
        ? {
            value: null,
            formula: offsetFormulaRefs(cell.formula, targetRow - row, targetColumn - column, {
              transpose,
              row,
              column,
            }),
          }
        : { value: cell.value, error: cell.error }
      write(working, to.id, [address, to.cells[address] ?? { value: null }, after], changes, own)
    }
  return true
}

/// The editor's Remove Duplicates over the snapshot: kept rows move up as values (a formula in a
/// moved row lands as its stored result) and the rows left over are cleared.
function removeDuplicates(
  working: WorkbookSnapshot,
  operation: Operation<'remove_duplicates'>,
  changes: CellChange[],
  warnings: string[],
  own: OwnCells,
): void {
  const bounds = parseRange(operation.range)
  const sheet = findSheet(working, operation.sheetId)
  const rows: CellState[][] = []
  for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
    const cells: CellState[] = []
    for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1)
      cells.push(sheet.cells[formatAddress(row, column)] ?? { value: null })
    rows.push(cells)
  }
  const { kept, removed } = dedupeRows(
    rows.map((cells) => cells.map((cell) => cell.value)),
    operation.hasHeader ?? false,
    operation.columns?.map((label) => columnIndex(label) - bounds.startColumn),
  )
  if (removed === 0) warnings.push(`remove_duplicates ${operation.range}: no duplicate rows`)
  rows.forEach((cells, offset) => {
    const source = kept[offset]
    if (source === offset) return
    cells.forEach((before, column) => {
      const { value = null, error } = (source !== undefined && rows[source]?.[column]) || {}
      if (before.formula === undefined && before.value === value && before.error === error) return
      const address = formatAddress(bounds.startRow + offset, bounds.startColumn + column)
      write(working, sheet.id, [address, before, { value, error }], changes, own)
    })
  })
}

/** Whether a sheet other than `except` has the name; Excel tells no two names apart by capitals. */
export function nameTaken(workbook: WorkbookSnapshot, name: string, except?: string): boolean {
  return workbook.sheets.some(
    (sheet) => sheet.id !== except && sheet.name.toLowerCase() === name.toLowerCase(),
  )
}

/// Cell formulas and chart series references (a chart made earlier in the batch reads
/// the renamed tab, not a new tab that takes the old name).
export function renameInFormulas(
  snapshot: WorkbookSnapshot,
  { renameInFormula }: WorkbookOptions,
  before: string,
  after: string,
): void {
  if (!renameInFormula) return
  const rewrite = (formula: string) => renameInFormula(formula, before, after)
  for (const sheet of snapshot.sheets) {
    let cells: Record<string, CellState> | undefined
    for (const [address, cell] of Object.entries(sheet.cells)) {
      if (cell.formula === undefined) continue
      const formula = rewrite(cell.formula)
      if (formula === cell.formula) continue
      cells ??= { ...sheet.cells }
      cells[address] = { ...cell, formula }
    }
    const visuals = sheet.visuals?.map((visual) => ({
      ...visual,
      chart: {
        ...visual.chart,
        series: visual.chart.series.map((series) => ({
          ...series,
          ...(series.nameRef === undefined ? {} : { nameRef: rewrite(series.nameRef) }),
          ...(series.valuesRef === undefined ? {} : { valuesRef: rewrite(series.valuesRef) }),
          ...(series.categoriesRef === undefined
            ? {}
            : { categoriesRef: rewrite(series.categoriesRef) }),
        })),
      },
    }))
    if (cells || visuals)
      replaceSheet(snapshot, { ...sheet, ...(cells && { cells }), ...(visuals && { visuals }) })
  }
}
