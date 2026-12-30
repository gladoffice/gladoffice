// SPDX-License-Identifier: Apache-2.0
import { resolveDuplicateSource } from '../edit-journal'
import { type LazyWorkbookState, lazySheetMeta, type UniverRuntime } from '../univer-state'
import { netAxisDelta, screenToFile } from '../view-transform'
import { createColumnData, createRowData } from './load'

/// Gives the lines the grid has grown by what the file says of them, a copy's what it says of
/// the sheet copied: no range read brings it (spreadsheet.md, Hidden rows without an element).
/// A line with a record is left alone: the person may have shown it. Returns the lines dressed.
export function dressNewLines(
  { univerAPI }: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
  axis: 'row' | 'column',
): number[] {
  const source = resolveDuplicateSource(state.editJournal, sheetId)
  const file = source === undefined ? undefined : lazySheetMeta(state, source)
  const sheet = univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)?.getSheet()
  if (!file || !sheet) return []
  const ops = state.editJournal.structuralOps.get(sheetId) ?? []
  const { rowData, columnData } = sheet.getConfig()
  const isRow = axis === 'row'
  const count = isRow ? sheet.getRowCount() : sheet.getColumnCount()
  const fileCount = count - netAxisDelta(ops, axis)
  const own: Record<number, object | undefined> = isRow ? rowData : columnData
  const said: Record<number, object> = isRow
    ? createRowData(file, fileCount)
    : createColumnData(file, state.file.styles, fileCount)
  const dressed: number[] = []
  if (Object.keys(said).length === 0) return dressed
  for (let line = 0; line < count; line += 1) {
    const fileLine = own[line] ? null : screenToFile(ops, axis, line)
    if (fileLine === null || !said[fileLine]) continue
    own[line] = said[fileLine]
    dressed.push(line)
  }
  return dressed
}
