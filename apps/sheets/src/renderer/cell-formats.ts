// SPDX-License-Identifier: Apache-2.0
import { parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { readSheetRangeMapped } from './univer-sync'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'

/** The number formats of a range's cells. */
export async function readCellFormats(
  state: LazyWorkbookState,
  runtime: UniverRuntime,
  sheetId: string,
  range: string,
): Promise<string[][]> {
  const sheet = runtime.univerAPI.getActiveWorkbook()!.getSheetBySheetId(sheetId)!
  const formats: string[][] = sheet.getRange(range).getNumberFormats()
  const meta = state.file.sheets.find(({ id }) => id === sheetId)
  if (!state.formulaMode && meta) {
    // the grid has no format for a cell still to be loaded: the file's, unless changed here
    const bounds = parseRange(range)
    const edited = state.editJournal.cells.get(sheetId)
    const mapped = await readSheetRangeMapped(state, sheetId, { ...bounds }, meta)
    for (const { row, column, styleIndex } of mapped?.screen.cells ?? []) {
      const edit = edited?.get(`${row}:${column}`)
      const own = state.file.styles[styleIndex ?? -1]?.numberFormat
      if (own && !edit?.styleReset && edit?.style?.numberFormat === undefined)
        formats[row - bounds.startRow]![column - bounds.startColumn] = own
    }
  }
  return formats
}
