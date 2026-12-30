// SPDX-License-Identifier: Apache-2.0
/**
 * Data › Text to Columns. Univer's `sheet.command.split-text-to-columns` writes one
 * column past the split fields (clearing it) and reads its own row index as an
 * absolute row, so a selection below row 1 is not split at all. This is that command
 * corrected: each row writes exactly the fields it splits into, a blank row writes
 * nothing, and the change is one undo step. A field is read as if it were typed: by the
 * Region (region-typing.ts).
 */
import {
  CellValueType,
  CommandType,
  ICommandService,
  IUndoRedoService,
  IUniverInstanceService,
  ObjectMatrix,
  getNumfmtParseValueFilter,
  sequenceExecute,
  type ICellData,
  type ICommand,
  type IDisposable,
  type IRange,
} from '@univerjs/core'
import {
  InsertColMutation,
  InsertColMutationUndoFactory,
  RemoveColMutation,
  SetRangeValuesMutation,
  SetRangeValuesUndoMutationFactory,
  getSheetCommandTarget,
  splitRangeText,
  type SplitDelimiterEnum,
} from '@univerjs/sheets'
import { numberCell, regionTypedCell } from './region-typing'
import type { UniverWorksheet } from './univer-state'

/** A text a command writes, read as if typed: by the Region, then as Univer reads en-US. */
export function typedText(text: string, pattern: string | undefined, date1904: boolean): ICellData {
  const cell = regionTypedCell({ v: text }, pattern, date1904)!
  const read = cell.t ? null : getNumfmtParseValueFilter(text.trim())
  // a plain number needs no format: the grid reads it, and keeps a long one whole
  return read?.z ? numberCell(cell, { v: Number(read.v), z: read.z }, pattern, date1904) : cell
}

/** The number a text typed outside the grid means, as the file holds it; a text that is none. */
export function plainNumber(text: string, date1904: boolean): string {
  const cell = typedText(text, undefined, date1904)
  return cell.t === CellValueType.NUMBER ? String(cell.v) : text
}

/** `typedText` for one cell of a sheet, by the format the cell shows. */
export function typedCellAt(
  sheet: UniverWorksheet,
  row: number,
  column: number,
  text: string,
  date1904: boolean,
): ICellData {
  const pattern = sheet.getSheet().getComposedCellStyle(row, column)?.n?.pattern
  return typedText(text, pattern, date1904)
}

export const SPLIT_TEXT_TO_COLUMNS_ID = 'gladoffice.command.split-text-to-columns'

export interface SplitTextToColumnsParams {
  unitId?: string
  subUnitId?: string
  range: IRange
  delimiter?: SplitDelimiterEnum
  customDelimiter?: string
  treatMultipleDelimitersAsOne?: boolean
  date1904?: boolean
}

const splitTextToColumnsCommand: ICommand<SplitTextToColumnsParams> = {
  id: SPLIT_TEXT_TO_COLUMNS_ID,
  type: CommandType.COMMAND,
  handler: (accessor, params) => {
    if (!params) return false
    const target = getSheetCommandTarget(accessor.get(IUniverInstanceService), params)
    if (!target) return false
    const { unitId, subUnitId, worksheet } = target
    const { range } = params
    if (range.startColumn !== range.endColumn) return false
    const { rs } = splitRangeText(
      worksheet,
      range,
      params.delimiter,
      params.customDelimiter,
      params.treatMultipleDelimitersAsOne,
    )
    const column = range.startColumn
    const widest = Math.max(0, ...rs.map((fields) => fields?.length ?? 0))
    const redo: { id: string; params: object }[] = []
    const undo: { id: string; params: object }[] = []
    // more fields than the sheet has columns: add the columns first (undone last)
    const missing = column + widest - worksheet.getColumnCount()
    if (missing > 0) {
      const last = worksheet.getColumnCount() - 1
      const insert = {
        unitId,
        subUnitId,
        range: {
          startRow: 0,
          endRow: worksheet.getRowCount() - 1,
          startColumn: last,
          endColumn: last + missing - 1,
        },
      }
      redo.push({ id: InsertColMutation.id, params: insert })
      undo.push({
        id: RemoveColMutation.id,
        params: InsertColMutationUndoFactory(accessor, insert),
      })
    }
    const cells = new ObjectMatrix<ICellData>()
    rs.forEach((fields, offset) => {
      // a blank cell, or text without the delimiter, stays as it is
      if (!fields || fields.length < 2) return
      const row = range.startRow + offset
      fields.forEach((field, i) => {
        const pattern = worksheet.getComposedCellStyle(row, column + i)?.n?.pattern
        const read = field ? typedText(field, pattern, params.date1904 === true) : { v: null }
        cells.setValue(row, column + i, { ...read, p: null, f: null, si: null })
      })
    })
    const values = { unitId, subUnitId, cellValue: cells.getMatrix() }
    redo.push({ id: SetRangeValuesMutation.id, params: values })
    undo.unshift({
      id: SetRangeValuesMutation.id,
      params: SetRangeValuesUndoMutationFactory(accessor, values),
    })
    const commands = accessor.get(ICommandService)
    if (!sequenceExecute(redo, commands).result) return false
    accessor.get(IUndoRedoService).pushUndoRedo({
      unitID: unitId,
      undoMutations: undo,
      redoMutations: redo,
    })
    return true
  },
}

export function registerTextToColumns(commands: ICommandService): IDisposable {
  return commands.registerCommand(splitTextToColumnsCommand)
}

/** Registers the command the first time a workbook's ribbon uses it. */
export function ensureTextToColumns(commands: ICommandService): void {
  if (!commands.hasCommand(SPLIT_TEXT_TO_COLUMNS_ID)) registerTextToColumns(commands)
}
