// SPDX-License-Identifier: Apache-2.0
// What a cell write may change (docs/spec/editors/spreadsheet.md, Cell writes). Every write,
// undo and redo ends in Univer's set-range-values mutation, which derives the type again when a
// write names no value (a bold text "007" became the number 7) and keeps the old rich text under
// a new plain value (the old text stayed on show and was saved). A cell that gets a content without
// being brought back whole no longer has the file's (held-cells.ts).
import {
  IUniverInstanceService,
  type ICellData,
  type Nullable,
  type Workbook,
} from '@univerjs/core'
import { SetRangeValuesMutation, type ISetRangeValuesMutationParams } from '@univerjs/sheets'
import { hasOwnContent, withoutHold } from './held-cells'

const univerWrite = SetRangeValuesMutation.handler

function ruled(cell: ICellData, old: Nullable<ICellData>): ICellData {
  // a formula that moved is taken out of its old place, where a held cell may stand by then
  const says = cell.v !== undefined || cell.p !== undefined || Boolean(cell.f ?? cell.si)
  if (old && says && cell.custom === undefined && hasOwnContent(old))
    return ruled({ ...cell, custom: withoutHold(old) }, old)
  if (cell.v === undefined) return old?.t && cell.t !== old.t ? { ...cell, t: old.t } : cell
  return old?.p && cell.p === undefined ? { ...cell, p: null } : cell
}

/**
 * Idempotent. The mutation's own params stay as they came: the edit journal, the undo stack and
 * `preserveStyleReplay` read them, and one cell object may stand for a whole range. Only a style
 * given by its id becomes the style in them, as Univer does: the journal reads no ids.
 */
export function installCellWriteRule(): void {
  SetRangeValuesMutation.handler = (accessor, params) => {
    const workbook = accessor.get(IUniverInstanceService).getUnit<Workbook>(params.unitId)
    const cells = workbook?.getSheetBySheetId(params.subUnitId)?.getCellMatrix()
    if (!cells || !params.cellValue) return univerWrite(accessor, params)
    const cellValue: NonNullable<ISetRangeValuesMutationParams['cellValue']> = {}
    for (const row in params.cellValue) {
      const written = params.cellValue[row]!
      let line = written
      for (const column in written) {
        const cell = written[column]
        if (typeof cell?.s === 'string') cell.s = workbook!.getStyles().get(cell.s)
        const next = cell && ruled(cell, cells.getValue(+row, +column))
        if (next === cell) continue
        if (line === written) line = { ...written }
        line[column] = next
      }
      cellValue[row] = line
    }
    return univerWrite(accessor, { ...params, cellValue })
  }
}
