// SPDX-License-Identifier: Apache-2.0
/**
 * Excel's own limits, held where every edit passes (docs/spec/editors/spreadsheet.md,
 * Limits). The parameters are the objects the grid, the journal and the history then use,
 * so a corrected value is the one the person sees, saves, undoes and redoes.
 */
import {
  CellValueType,
  DEFAULT_WORKSHEET_COLUMN_WIDTH,
  DEFAULT_WORKSHEET_ROW_HEIGHT,
  IUndoRedoService,
  type ICellData,
  type IRange,
} from '@univerjs/core'
import { CELL_TEXT_MAX, cutText, dedupeSheetName } from '@gladoffice/xlsx-gateway/glad/excel-limits'
import { withTableName } from '@gladoffice/xlsx-gateway/glad/table-references'
import { getWorkbookMdw, SET_RANGE_VALUES_MUTATION } from './app-constants'
import { t } from './i18n/locale'
import {
  characterWidthToPixels,
  paddedBaseColumnWidth,
  resolveDefaultRowHeightPt,
} from './univer-sync/load'
import { tableAt } from './table-references'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

interface LimitedParams {
  subUnitId?: string
  name?: string
  sheet?: { id?: string; name?: string; defaultColumnWidth?: number; defaultRowHeight?: number }
  ranges?: IRange[]
  rowHeight?: number | Record<number, number>
  colWidth?: number | Record<number, number>
  cellValue?: Record<number, Record<number, ICellData | null> | null>
}

const held = (size: number | Record<number, number>, max: number): typeof size =>
  typeof size === 'number'
    ? Math.min(Math.max(size, 1), max)
    : Object.fromEntries(
        Object.entries(size).map(([line, px]) => [line, Math.min(Math.max(px, 1), max)]),
      )

/** How often an edit lost something, and what was said last, for the assistant (op-executor.ts). */
export const textCuts = { count: 0, said: '' }

function cutCell(cell: ICellData | null): boolean {
  // lines typed in a cell and formatted text come as a document, which ends in \r\n
  const lines = cell?.p?.body?.dataStream.replace(/\r\n$/, '')
  const text = lines ?? cell?.v
  if (!cell || typeof text !== 'string' || text.length <= CELL_TEXT_MAX) return false
  cell.v = cutText(text.replace(/\r/g, '\n'), CELL_TEXT_MAX)
  if (lines !== undefined) cell.p = null
  return true
}

/**
 * Corrects a command's parameters; what it says when something of the person's is left out.
 * `copied`: the sheet an inserted one is a copy of.
 */
export function holdToExcelLimits(
  id: string,
  given: unknown,
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  copied?: string,
): string | undefined {
  const params = given as LimitedParams
  if (id === 'sheet.command.set-worksheet-name' || id === 'sheet.mutation.insert-sheet') {
    const target = params.sheet ?? params
    // the file's own sheet, back after an undo, keeps the name it had
    if (!target.name || state.file.sheets.some((sheet) => sheet.id === params.sheet?.id)) return
    // a new sheet has Univer's own cell size, and would open again with Excel's
    if (
      params.sheet?.defaultColumnWidth === DEFAULT_WORKSHEET_COLUMN_WIDTH &&
      params.sheet.defaultRowHeight === DEFAULT_WORKSHEET_ROW_HEIGHT
    ) {
      const plain = { defaultRowHeight: null }
      params.sheet.defaultColumnWidth = characterWidthToPixels(paddedBaseColumnWidth(null))
      params.sheet.defaultRowHeight = (resolveDefaultRowHeightPt(state.file, plain) * 96) / 72
    }
    const workbook = runtime.univerAPI.getActiveWorkbook()
    const sheets = workbook?.getSheets() ?? []
    const renamed = params.sheet
      ? undefined
      : (params.subUnitId ?? workbook?.getActiveSheet()?.getSheetId())
    const source = sheets.find((sheet) => sheet.getSheetId() === copied)?.getSheetName()
    const asked = target.name
    target.name = dedupeSheetName(
      source !== undefined && asked.length > 31 ? source : asked,
      sheets.filter((sheet) => sheet.getSheetId() !== renamed).map((sheet) => sheet.getSheetName()),
    )
    if (!params.sheet && target.name !== asked)
      return t('appSheetNameChanged', { name: target.name })
  } else if (id === 'sheet.mutation.set-worksheet-row-height') {
    // 409.5 points
    if (params.rowHeight !== undefined) params.rowHeight = held(params.rowHeight, 546)
  } else if (id === 'sheet.mutation.set-worksheet-col-width') {
    if (params.colWidth !== undefined)
      params.colWidth = held(params.colWidth, 255 * getWorkbookMdw())
  } else if (id === SET_RANGE_VALUES_MUTATION) {
    // an Undo gives back what was there, a CSV file's longer text too
    const undo = runtime.univer.__getInjector().get(IUndoRedoService).pitchTopUndoElement()
    if (undo?.undoMutations.some((mutation) => mutation.params === given)) return
    let said: string | undefined
    for (const [row, cells] of Object.entries(params.cellValue ?? {}))
      for (const [column, cell] of Object.entries(cells ?? {})) {
        if (cutCell(cell)) said = t('appCellTextCut')
        if (!cell?.f?.includes('[')) continue
        const table = tableAt(state, params.subUnitId!, +row, +column)
        const named = withTableName(cell.f, table?.name ?? 'T')
        if (table) cell.f = named
        else if (named !== cell.f) {
          // a file may not hold it; Univer writes a formula even when the edit is cancelled here
          Object.assign(cell, { v: cell.f, f: null, t: CellValueType.FORCE_STRING })
          said = t('appFormulaNoTable')
        }
      }
    if (said) Object.assign(textCuts, { count: textCuts.count + 1, said })
    return said
  }
  return undefined
}
