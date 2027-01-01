// SPDX-License-Identifier: Apache-2.0
/// Which cells hold what the file has, so that an edit overwrites nothing the user never saw
/// (docs/spec/editors/spreadsheet.md, Typing while the file loads).
import { type IRange, Rectangle } from '@univerjs/core'
import type { WorkbookFile } from '../../shared/desktop-api'
import type { LazyWorkbookState } from '../univer-state'
import { lazySheetScreenExtent } from '../file-cells'
import { screenToFile } from '../view-transform'

/// What the grid has of each sheet while a full preload runs, in the file's own lines:
/// `loadedRanges` gets a sheet only at its end.
const shown = new WeakMap<LazyWorkbookState, Map<string, IRange[]>>()

const covers = (range: IRange, row: number, column: number) =>
  Rectangle.contains(range, {
    startRow: row,
    endRow: row,
    startColumn: column,
    endColumn: column,
  })

/** A full preload starts: one that failed before it may have lost its rows to scrolling since. */
export const forgetShownRanges = (state: LazyWorkbookState) => shown.delete(state)

/** `range` was written while a full preload runs. */
export function noteShownRange(state: LazyWorkbookState, sheetId: string, range: IRange): void {
  // lines moved already: the range is not the file's any more
  if (state.editJournal.structuralOps.get(sheetId)?.length) return
  const sheets = shown.get(state) ?? new Map<string, IRange[]>()
  shown.set(state, sheets.set(sheetId, [...(sheets.get(sheetId) ?? []), range]))
}

/** Whether the file may still bring content for this cell of the grid. */
export function isCellStillLoading(
  state: LazyWorkbookState,
  sheet: WorkbookFile['sheets'][number],
  row: number,
  column: number,
): boolean {
  if (state.flags.preloadComplete) return false
  // Beyond the file's used range every cell is genuinely empty, and nothing streams into the
  // lines inserted this session. Structural ops shift the data's extent.
  const ops = state.editJournal.structuralOps.get(sheet.id) ?? []
  const extent = lazySheetScreenExtent(state, sheet.id, Infinity, sheet)!
  if (row >= extent.rows || column >= extent.columns) return false
  const fileRow = screenToFile(ops, 'row', row)
  const fileColumn = screenToFile(ops, 'column', column)
  if (fileRow === null || fileColumn === null) return false
  const loaded = state.loadedRanges.get(sheet.id)
  if (loaded) {
    if (covers(loaded, row, column)) return false
    if (row < (sheet.freeze?.frozenRows ?? 0) || column < (sheet.freeze?.frozenColumns ?? 0))
      return false
  }
  const ranges = state.flags.preloadRunning ? shown.get(state)?.get(sheet.id) : undefined
  return !ranges?.some((range) => covers(range, fileRow, fileColumn))
}
