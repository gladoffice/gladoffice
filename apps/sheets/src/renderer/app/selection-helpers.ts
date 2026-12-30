// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RefObject, Dispatch, SetStateAction } from 'react'
import { lazySheetScreenExtent } from '../file-cells'
import {
  type ActiveWorkbook,
  type UniverWorksheet,
  type UniverRuntime,
  type LazyWorkbookState,
} from '../univer-state'
import type { IStyleData, IRange } from '@univerjs/core'
import type { FrozenSelection } from '../ai/tools'
import {
  type DataExtent,
  clampBoundsToExtent,
  columnScopeHeaders,
  boundsToA1,
} from '../ai/selection-scope'
import { hyperlinkEditAt } from '../edit-journal'
import { watchKey, type WatchCell, type WatchRowValue } from '../watch-cells'

export interface SelectionHelpersDeps {
  readonly univerRef: RefObject<UniverRuntime | null>
  readonly watchCells: readonly WatchCell[]
  readonly setWatchCells: Dispatch<SetStateAction<readonly WatchCell[]>>
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly aiScopeKeyRef: RefObject<string | null>
  readonly setAiScope: Dispatch<SetStateAction<FrozenSelection | null>>
  readonly setAiScopeDismissed: Dispatch<SetStateAction<boolean>>
}

/// The selection readers behind the Watch Window, the font picker, the AI scope chip and
/// links; the App controller delegates here with the values it reads at call time.
export function selectionHelpers(deps: SelectionHelpersDeps) {
  const {
    univerRef,
    watchCells,
    setWatchCells,
    lazyWorkbookRef,
    aiScopeKeyRef,
    setAiScope,
    setAiScopeDismissed,
  } = deps
  /// Adds every cell of the active selection (capped — a whole-column
  /// selection must not spawn a million watches) that isn't watched yet.
  function addWatchSelection(): void {
    const workbook = univerRef.current?.univerAPI.getActiveWorkbook()
    const worksheet = workbook?.getActiveSheet()
    const selection = workbook?.getActiveRange()?.getRange()
    if (!workbook || !worksheet || !selection) return
    const sheetId = worksheet.getSheetId()
    const seen = new Set(watchCells.map(watchKey))
    const added: WatchCell[] = []
    const CAP = 20
    outer: for (let row = selection.startRow; row <= selection.endRow; row += 1) {
      for (let column = selection.startColumn; column <= selection.endColumn; column += 1) {
        if (added.length >= CAP) break outer
        const cell = { sheetId, row, column }
        if (!seen.has(watchKey(cell))) added.push(cell)
      }
    }
    if (added.length > 0) setWatchCells([...watchCells, ...added])
  }

  function resolveWatch(cell: WatchCell): WatchRowValue | null {
    const workbook = univerRef.current?.univerAPI.getActiveWorkbook()
    const worksheet = workbook?.getSheetBySheetId(cell.sheetId)
    if (!worksheet) return null
    const range = worksheet.getRange(cell.row, cell.column, 1, 1)
    return {
      sheetName: worksheet.getSheetName(),
      value: range.getDisplayValue() ?? '',
      formula: range.getFormula() ?? '',
    }
  }

  function selectionStyle(
    range: NonNullable<ReturnType<ActiveWorkbook['getActiveRange']>>,
  ): IStyleData {
    // Resolves interned style references and merges row/col/sheet styles —
    // raw getCellData().s can be a style-id string with no fields on it.
    return range.getCellStyleData() ?? {}
  }

  function anchorCellValue(): number | string | null {
    try {
      const value = univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveRange()?.getValue()
      return typeof value === 'number' || typeof value === 'string' ? value : null
    } catch {
      return null
    }
  }

  /// The text the selection shows, from its top-left 100 × 100 cells at most: the
  /// characters a picked font must load before it applies (fonts.md, Sheets).
  function selectionCellText(): string {
    try {
      const sheet = univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()
      const range = sheet?.getActiveRange()
      if (!sheet || !range) return ''
      return sheet
        .getRange(
          range.getRow(),
          range.getColumn(),
          Math.min(range.getHeight(), 100),
          Math.min(range.getWidth(), 100),
        )
        .getDisplayValues()
        .flat()
        .join('')
    } catch {
      return ''
    }
  }

  /// Data extent of a sheet, floored by the file's own used range: cells stream
  /// into Univer lazily, so getLastRow/getLastColumn undercount a sheet the user
  /// has not scrolled through yet. The floor comes from the same screen-space
  /// extent the AI's workbook context reports, so the chip's range and the data
  /// area the model is told about survive inserted or deleted rows together.
  function sheetDataExtent(worksheet: UniverWorksheet): DataExtent {
    const state = lazyWorkbookRef.current
    const fileExtent = state ? lazySheetScreenExtent(state, worksheet.getSheetId()) : null
    return {
      lastRow: Math.max(worksheet.getLastRow(), (fileExtent?.rows ?? 0) - 1),
      lastColumn: Math.max(worksheet.getLastColumn(), (fileExtent?.columns ?? 0) - 1),
    }
  }

  /// Nulls the key too, so re-selecting the same range later still re-arms the
  /// chip instead of being mistaken for an unchanged selection.
  function clearAiScope(): void {
    aiScopeKeyRef.current = null
    setAiScope(null)
    setAiScopeDismissed(false)
  }

  /// Keeps the AI composer's scope chip in sync with the grid selection. Only a
  /// multi-cell range becomes a scope; moving to a different range re-arms a
  /// chip the user had dismissed, so a fresh drag means a fresh scope.
  function refreshAiScope(range: NonNullable<ReturnType<ActiveWorkbook['getActiveRange']>>): void {
    const worksheet = univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()
    const sheetId = worksheet?.getSheetId()
    let bounds: IRange
    try {
      bounds = range.getRange()
    } catch {
      // a disposing workbook or a stale cross-sheet range can race the read
      return
    }
    const multiCell = bounds.endRow > bounds.startRow || bounds.endColumn > bounds.startColumn
    if (!multiCell || !worksheet || !sheetId) {
      clearAiScope()
      return
    }
    let scope: FrozenSelection
    try {
      const extent = sheetDataExtent(worksheet)
      const clamped = clampBoundsToExtent(bounds, extent, {
        rowCount: worksheet.getMaxRows(),
        columnCount: worksheet.getMaxColumns(),
      })
      // Display text, so a date header names itself rather than its serial.
      const columns = columnScopeHeaders(clamped, extent, (column) =>
        String(worksheet.getRange(0, column, 1, 1).getDisplayValue() ?? ''),
      )
      scope = { a1: boundsToA1(clamped), sheetId, ...(columns ? { columns } : {}) }
    } catch {
      // same disposing-workbook race as above, now over the extent/header reads
      return
    }
    // Keyed on the clamped range: two whole-column drags of different heights
    // are the same scope, and re-selecting one must not re-arm a dismissed chip.
    const key = `${sheetId}!${scope.a1}`
    if (aiScopeKeyRef.current === key) return
    aiScopeKeyRef.current = key
    setAiScope(scope)
    setAiScopeDismissed(false)
  }

  function selectionLinkTarget(
    range: NonNullable<ReturnType<ActiveWorkbook['getActiveRange']>>,
  ): string | null {
    const state = lazyWorkbookRef.current
    const sheetId = univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
    if (!state || !sheetId) return null
    const row = range.getRow()
    const column = range.getColumn()
    const journaled = hyperlinkEditAt(state.editJournal, sheetId, row, column)
    if (journaled !== undefined) return journaled
    return state.hyperlinkTargets.get(sheetId)?.get(`${row}:${column}`) ?? null
  }
  return {
    addWatchSelection,
    resolveWatch,
    selectionStyle,
    anchorCellValue,
    selectionCellText,
    sheetDataExtent,
    clearAiScope,
    refreshAiScope,
    selectionLinkTarget,
  }
}
