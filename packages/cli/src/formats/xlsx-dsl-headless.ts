// SPDX-License-Identifier: Apache-2.0
// Editor ops that run headless by expanding into ops the CLI already applies
// (docs/spec/sheets-agent.md, Headless editor ops): textToColumns becomes setRange rows,
// subtotal becomes insertRows plus the total rows' labels, formulas and bold. The rules are
// the editor's own (@gladoffice/sheets-core/outline-subtotal), read against the workbook as
// the batch has left it so far.
import { columnIndex, columnLabel, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { WorkbookSnapshot } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { workbookOperationSchema } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { toEngineSheetOp } from '@gladoffice/sheets-core/op-catalog'
import {
  splitFields,
  SUBTOTAL_FUNCTION,
  subtotalFormula,
  subtotalGroups,
  subtotalRows,
} from '@gladoffice/sheets-core/outline-subtotal'
import { CliError, EXIT } from '../result'
import { OP_REJECTED, pinned } from './xlsx-dsl'
import type { NormalizedOp } from './xlsx-dsl-expand'
import { describeError } from './xlsx-dsl-read'

/** The editor refuses more groups than this (appSubtotalTooManyGroups). */
const MAX_SUBTOTAL_GROUPS = 200

const letter = columnLabel

function parsed<K extends 'text_to_columns' | 'subtotal'>(op: NormalizedOp, kind: K) {
  const result = workbookOperationSchema.safeParse(toEngineSheetOp(op))
  if (!result.success || result.data.op !== kind) {
    const message = result.success ? 'invalid op' : describeError(result.error)
    throw rejected(op, message)
  }
  return result.data as Extract<typeof result.data, { op: K }>
}

function rejected(op: NormalizedOp, message: string): CliError {
  return new CliError(
    EXIT.usage,
    `ops[${op.__index}] (${op.op}) rejected: ${message}`,
    pinned(op.__index, op.op, message),
    OP_REJECTED,
  )
}

/** Data › Text to Columns: one setRange per cell that holds the delimiter. */
export function expandTextToColumns(op: NormalizedOp, current: WorkbookSnapshot): NormalizedOp[] {
  const data = parsed(op, 'text_to_columns')
  const bounds = parseRange(data.range)
  if (bounds.startColumn !== bounds.endColumn) throw rejected(op, 'range must be one column')
  if (data.delimiter === 'custom' && data.custom === undefined) {
    throw rejected(op, 'delimiter "custom" needs custom: one character')
  }
  const cells = current.sheets.find((sheet) => sheet.id === data.sheetId)?.cells ?? {}
  const column = letter(bounds.startColumn)
  const out: NormalizedOp[] = []
  for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
    const address = `${column}${row + 1}`
    const value = cells[address]?.value
    if (typeof value !== 'string' || cells[address]?.formula) continue
    const fields = splitFields(value, data.delimiter, data.custom, data.treatConsecutiveAsOne)
    if (fields === null) continue
    out.push({
      op: 'setRange',
      sheetId: data.sheetId,
      start: address,
      values: [fields],
      __index: op.__index,
    })
  }
  return out
}

/** Data › Subtotal: the rows inserted top to bottom, then each total row's cells. */
export function expandSubtotal(op: NormalizedOp, current: WorkbookSnapshot): NormalizedOp[] {
  const data = parsed(op, 'subtotal')
  const bounds = parseRange(data.range)
  const groupColumn = columnIndex(data.groupBy)
  const valueColumns = data.columns.map((column) => columnIndex(column))
  const inside = (column: number) => column >= bounds.startColumn && column <= bounds.endColumn
  if (!inside(groupColumn) || !valueColumns.every(inside)) {
    throw rejected(op, 'groupBy and columns must lie inside range')
  }
  if (valueColumns.includes(groupColumn)) throw rejected(op, 'groupBy cannot be one of columns')
  if (bounds.endRow <= bounds.startRow) throw rejected(op, 'range needs a header row and data rows')
  const cells = current.sheets.find((sheet) => sheet.id === data.sheetId)?.cells ?? {}
  const groupLetter = letter(groupColumn)
  const groupValues: unknown[] = []
  for (let row = bounds.startRow + 1; row <= bounds.endRow; row += 1) {
    groupValues.push(cells[`${groupLetter}${row + 1}`]?.value ?? null)
  }
  const groups = subtotalGroups(groupValues)
  if (groups.length > MAX_SUBTOTAL_GROUPS) {
    throw rejected(op, `more than ${MAX_SUBTOTAL_GROUPS} groups`)
  }
  const fn = SUBTOTAL_FUNCTION[data.function]
  const rows = subtotalRows(bounds.startRow, groups)
  const at = (fields: Record<string, unknown> & { op: string }): NormalizedOp =>
    ({
      ...fields,
      sheetId: data.sheetId,
      __index: op.__index,
    }) as NormalizedOp
  const out: NormalizedOp[] = rows.map((total) =>
    at({ op: 'insertRows', row: total.row + 1, count: 1 }),
  )
  // the editor writes each total row's label and formulas bold
  const bold = (address: string) =>
    at({ op: 'formatRange', range: `${address}:${address}`, format: { bold: true } })
  for (const total of rows) {
    const label = `${groupLetter}${total.row + 1}`
    out.push(at({ op: 'setCell', address: label, value: total.label }), bold(label))
    for (const column of valueColumns) {
      const valueLetter = letter(column)
      const address = `${valueLetter}${total.row + 1}`
      out.push(
        at({
          op: 'setFormula',
          address,
          formula: subtotalFormula(fn, valueLetter, total.from, total.to),
        }),
        bold(address),
      )
    }
  }
  return out
}
