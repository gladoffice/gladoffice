// SPDX-License-Identifier: Apache-2.0
// A typed number or date widens its column until it shows, where nobody set the column's width
// (docs/spec/editors/spreadsheet.md, Typed width). ISO/IEC 29500 calls such a width `bestFit`: it
// only grows, and only for what is typed.
import {
  CellValueType,
  ICommandService,
  IUniverInstanceService,
  toDisposable,
  UniverInstanceType,
  WrapStrategy,
  type ICellData,
  type IMutationInfo,
  type IRange,
  type Nullable,
  type Workbook,
  type Worksheet,
} from '@univerjs/core'
import {
  AFTER_CELL_EDIT,
  SetRangeValuesCommand,
  SetWorksheetColWidthMutation,
  SheetInterceptorService,
} from '@univerjs/sheets'
import { SET_NUMFMT_MUTATION } from './app-constants'
import { SHRINK_TO_FIT_KEY, widthToShow } from './numfmt-fix'
import type { UniverRuntime } from './univer-state'

interface Widths {
  readonly unitId: string
  readonly subUnitId: string
  readonly ranges: readonly IRange[]
  readonly colWidth: Readonly<Record<number, number>>
  /** The width follows what is typed; the listener of the edits reads it too. */
  readonly fitted: true
}

/** A shown column nobody gave a width: it has the sheet's own, or the one it last grew to. */
const mayGrow = (sheet: Worksheet, column: number): boolean => {
  const { w, hd, custom } = sheet.getColumnManager().getColumn(column) ?? {}
  return !hd && (w === undefined || w === custom?.fitted)
}

/** Whole points, as the reader gives a width back (characterWidthToPixels). */
const inPoints = (pixels: number): number => (Math.ceil(pixels * 0.75) * 4) / 3

export function installTypedWidth(
  runtime: UniverRuntime,
  date1904: () => boolean,
): { dispose(): void } {
  const injector = runtime.univer.__getInjector()
  const interceptors = injector.get(SheetInterceptorService)
  const instances = injector.get(IUniverInstanceService)
  const sheetOf = (unitId: string, sheetId: string) =>
    instances.getUnit<Workbook>(unitId, UniverInstanceType.UNIVER_SHEET)?.getSheetBySheetId(sheetId)

  let typed: Nullable<ICellData>
  const typing = interceptors.writeCellInterceptor.intercept(AFTER_CELL_EDIT, {
    // Univer asks one after the other, the highest first and its own -1 last: after the Region (10),
    // the number formats (0) and the line breaks (-0.5) the cell is as it will be written
    priority: -0.9,
    handler: (cell, _context, next) => (typed = next(cell)),
  })

  const own = interceptors.onCommandExecute.bind(interceptors)
  const grow: typeof own = (info) => {
    const result = own(info)
    if (info.id !== SetRangeValuesCommand.id || !typed) return result
    const { unitId, subUnitId, cellValue } = info.params as {
      unitId: string
      subUnitId: string
      cellValue?: Record<number, Record<number, ICellData>>
    }
    const [row, cells] = Object.entries(cellValue ?? {})[0] ?? []
    if (!cells || Object.values(cells)[0] !== typed) return result
    typed = undefined
    const sheet = sheetOf(unitId, subUnitId)
    const cell = sheet?.getCellRaw(Number(row), Number(Object.keys(cells)[0]))
    const value = Number(cell?.v)
    if (!sheet || cell?.f || cell?.t !== CellValueType.NUMBER || !Number.isFinite(value))
      return result
    // the format Univer read with the value is set only after this
    const read = result.redos.find(({ id }) => id === SET_NUMFMT_MUTATION)?.params as
      { refMap: Record<string, { pattern: string }> } | undefined
    const pattern = Object.values(read?.refMap ?? {})[0]?.pattern
    const before: Record<number, number> = {}
    const after: Record<number, number> = {}
    for (const column of Object.keys(cells).map(Number)) {
      if (!mayGrow(sheet, column) || sheet.getMergedCell(Number(row), column)) continue
      if (sheet.getCellRaw(Number(row), column)?.custom?.[SHRINK_TO_FIT_KEY]) continue
      const style = sheet.getComposedCellStyle(Number(row), column)
      if (style?.tb === WrapStrategy.WRAP || style?.tr?.a || style?.tr?.v) continue
      const now = sheet.getColumnWidth(column)
      const width = inPoints(
        widthToShow(value, pattern ?? style?.n?.pattern, style, now, date1904()),
      )
      if (width <= now) continue
      before[column] = now
      after[column] = width
    }
    const columns = Object.keys(after).map(Number)
    if (columns.length === 0) return result
    const ranges = columns.map((column) => ({
      startRow: 0,
      endRow: sheet.getRowCount() - 1,
      startColumn: column,
      endColumn: column,
    }))
    const set = (colWidth: Record<number, number>): IMutationInfo => ({
      id: SetWorksheetColWidthMutation.id,
      params: { unitId, subUnitId, ranges, colWidth, fitted: true } satisfies Widths,
    })
    return {
      ...result,
      redos: [...result.redos, set(after)],
      undos: [...result.undos, set(before)],
    }
  }
  interceptors.onCommandExecute = grow

  const marks = injector.get(ICommandService).onCommandExecuted(({ id, params }) => {
    if (id !== SetWorksheetColWidthMutation.id || !(params as Widths).fitted) return
    const { unitId, subUnitId, colWidth } = params as Widths
    const columns = sheetOf(unitId, subUnitId)?.getColumnManager()
    for (const [column, width] of Object.entries(colWidth)) {
      const data = columns?.getColumn(Number(column))
      if (data) data.custom = { ...data.custom, fitted: width }
    }
  })
  return toDisposable(() => {
    typing()
    marks.dispose()
    if (interceptors.onCommandExecute === grow) interceptors.onCommandExecute = own
  })
}
