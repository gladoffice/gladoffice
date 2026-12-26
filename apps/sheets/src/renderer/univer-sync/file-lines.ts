// SPDX-License-Identifier: Apache-2.0
import type { LazyWorkbookState, UniverRuntime } from '../univer-state'
import { lazySheetMeta } from '../univer-state'
import { netAxisDelta, screenToFile } from '../view-transform'
import { createColumnData, createRowData } from './load'

/// Gives the lines the grid has grown by what the file says of them: no range read brings it
/// (spreadsheet.md, Hidden rows without an element). A line with a record is left alone:
/// it was there before, and the person may have shown it.
export function dressNewLines(
  { univerAPI }: UniverRuntime,
  state: LazyWorkbookState | null,
  params: unknown,
): void {
  const { unitId, subUnitId } = params as { unitId: string; subUnitId: string }
  if (!state || unitId !== `file-${state.file.sha256}`) return
  const file = lazySheetMeta(state, subUnitId)
  const sheet = univerAPI.getActiveWorkbook()?.getSheetBySheetId(subUnitId)?.getSheet()
  if (!file || !sheet) return
  const ops = state.editJournal.structuralOps.get(subUnitId) ?? []
  const dress = (
    axis: 'row' | 'column',
    count: number,
    own: Record<number, object | undefined>,
    read: (fileCount: number) => Record<number, object>,
  ) => {
    const said = read(count - netAxisDelta(ops, axis))
    if (Object.keys(said).length === 0) return
    for (let line = 0; line < count; line += 1) {
      const fileLine = own[line] ? null : screenToFile(ops, axis, line)
      if (fileLine !== null && said[fileLine]) own[line] = said[fileLine]
    }
  }
  const { rowData, columnData } = sheet.getConfig()
  dress('row', sheet.getRowCount(), rowData, (count) => createRowData(file, count))
  dress('column', sheet.getColumnCount(), columnData, (count) =>
    createColumnData(file, state.file.styles, count),
  )
}
