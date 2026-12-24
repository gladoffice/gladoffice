// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { keepActiveSheet } from '../sheet-focus'
import type { IRange } from '@univerjs/core'
import { parseRange, rangeCellCount } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { WorkbookRangeResult } from '../../shared/desktop-api'
import { t } from '../i18n/locale'
import {
  fileRangeToScreenRange,
  fileRangeToScreenRanges,
  mapRangeResultToScreen,
  netAxisDelta,
} from '../view-transform'
import type { UniverRuntime, LazyWorkbookState } from '../univer-state'
import { isManualCalculation } from '../calc-options'
import { requestFullRecalcAfterStream } from '../formula-stream-hold'
import { resolveDefaultRowHeightPt } from './load'
import { degradeCostlyFormulas } from './lazy-window'
import { storeFormulaText } from './recalc'
import { SIDECAR_RANGE_CELL_LIMIT, recordHyperlinks, captureSheetFileState } from './range-loading'
import {
  recordRowStyleKeys,
  recordHiddenFileRows,
  sheetRowColStyleKeys,
  hiddenRowsInfo,
  applyRowProperties,
} from './row-properties'
import { recordCachedFormulaValues, patchWorksheetRange, applyMerges } from './worksheet-patch'
import { formulaCellKeepsCache } from './formula-cache'
import {
  inheritedWrapLookup,
  wrapAutoFitRows,
  measureWrapAutoFitRows,
  takeContaminatedRows,
  resetStaleWrapAutoHeights,
  trackPreIndexMeasuredRows,
} from './wrap-autofit'
import { applySheetFilter } from './filters'
import { applyDataValidations } from './data-validation'
import { applyConditionalRules } from './conditional-format'

/// Formula mode: pull every sheet block by block and patch cells with their
/// Record the follower cells of legacy CSE array formulas: every cell
/// a master's `<f t="array" ref>` covers except the master itself. Masters
/// sit at the range's top-left, so ascending row-block order sees each master
/// before its followers. Coordinates are screen-space (mapped through `ops`).
export function collectArrayFollowers(
  followers: Set<string>,
  cells: WorkbookRangeResult['cells'],
  ops: Parameters<typeof fileRangeToScreenRange>[0],
): void {
  for (const cell of cells) {
    if (!cell.arrayRef || !cell.formula) continue
    // A master installed as its cached value (usable cache, unsupported
    // function, Google DUMMYFUNCTION, unresolved name) never spills again —
    // blanking its followers would empty the range.
    if (formulaCellKeepsCache(cell)) continue
    let bounds: IRange
    try {
      bounds = parseRange(cell.arrayRef)
    } catch {
      continue
    }
    if (rangeCellCount(bounds) > 100_000) continue
    // Exact rectangles, not the envelope: a follower marking blanks the cell,
    // so unrelated lines moved or left between the survivors must stay out.
    const rects = ops.length > 0 ? fileRangeToScreenRanges(ops, bounds) : [bounds]
    for (const rect of rects) {
      for (let row = rect.startRow; row <= rect.endRow; row += 1) {
        for (let column = rect.startColumn; column <= rect.endColumn; column += 1) {
          if (row === cell.row && column === cell.column) continue
          followers.add(`${row}:${column}`)
        }
      }
    }
  }
}

/// formulas so Univer's engine recalculates the whole workbook locally.
export async function preloadEntireWorkbook(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  setMessage: (message: string) => void,
): Promise<void> {
  const state = lazyWorkbookRef.current
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!state || !workbook) return
  state.flags.preloadRunning = true
  try {
    await preloadEntireWorkbookInner(runtime, state, workbook, lazyWorkbookRef, setMessage)
  } finally {
    state.flags.preloadRunning = false
  }
}

async function preloadEntireWorkbookInner(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  workbook: NonNullable<ReturnType<UniverRuntime['univerAPI']['getActiveWorkbook']>>,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  setMessage: (message: string) => void,
): Promise<void> {
  for (const sheet of state.file.sheets) {
    const worksheet = workbook.getSheetBySheetId(sheet.id)
    if (!worksheet) continue
    const sheetId = sheet.id
    const rowsPerBlock = Math.max(1, Math.floor(SIDECAR_RANGE_CELL_LIMIT / sheet.columnCount))
    const arrayFollowers = new Set<string>()
    for (let startRow = 0; startRow < sheet.rowCount; startRow += rowsPerBlock) {
      if (lazyWorkbookRef.current !== state) return
      const range: IRange = {
        startRow,
        endRow: Math.min(sheet.rowCount - 1, startRow + rowsPerBlock - 1),
        startColumn: 0,
        endColumn: sheet.columnCount - 1,
      }
      let result
      try {
        result = await window.desktopApi.readWorkbookRange({
          sessionId: state.file.sessionId,
          sheetId,
          range,
        })
        let guard = 0
        while (
          !result.indexingComplete &&
          (result.indexedThroughRow === null || result.indexedThroughRow < range.endRow) &&
          guard < 400
        ) {
          await new Promise((resolve) => setTimeout(resolve, 150))
          guard += 1
          result = await window.desktopApi.readWorkbookRange({
            sessionId: state.file.sessionId,
            sheetId,
            range,
          })
        }
      } catch (error: unknown) {
        if (lazyWorkbookRef.current === state)
          setMessage(error instanceof Error ? error.message : t('appReadRangeFailed'))
        return
      }
      if (lazyWorkbookRef.current !== state) return
      // Structural edits made while the preload runs shift screen positions;
      // install each block through the current mapping.
      const ops = state.editJournal.structuralOps.get(sheetId) ?? []
      const screenRange = ops.length === 0 ? range : fileRangeToScreenRange(ops, range)
      if (screenRange === null) continue
      const screen = ops.length === 0 ? result : mapRangeResultToScreen(ops, result)
      if (state.formulaMode) recordCachedFormulaValues(state, sheetId, screen.cells)
      // Value mode installs cached results (like loadRange): live formulas
      // belong to the sidecar there, and a formula install would detach them
      // and storm Univer's engine.
      const installable = state.formulaMode
        ? degradeCostlyFormulas(state, sheet.name, screen.cells)
        : screen.cells
      if (state.formulaMode) collectArrayFollowers(arrayFollowers, installable, ops)
      recordRowStyleKeys(state, sheetId, screen.rows)
      recordHiddenFileRows(state, sheetId, screen.rows, screenRange)
      patchWorksheetRange(
        worksheet,
        undefined,
        screenRange,
        installable,
        state.file.styles,
        screen.hyperlinks,
        sheet.tables,
        sheet.pivotTables,
        sheet.freeze,
        state.formulaMode,
        state.editJournal,
        state.closure.pinned.get(sheetId),
        state.recalc.overlay.get(sheetId),
        state.formulaMode ? arrayFollowers : undefined,
        sheetRowColStyleKeys(state, sheetId),
        inheritedWrapLookup(state.file.styles, screen.rows, sheet.columnWidths),
        hiddenRowsInfo(state, sheetId),
      )
      // Every mode needs formulaText for the formula bar (see loadRange):
      // value-mode cells install cached results with no `f` in the grid, and
      // after the preload declares full loadedRanges no later viewport load
      // will harvest it. File coordinates, like loadRange under ops (screen
      // equals result here when no ops exist).
      storeFormulaText(state, sheetId, result.cells)
      recordHyperlinks(state, sheetId, screen.hyperlinks)
      keepActiveSheet(worksheet, () => {
        applyRowProperties(runtime, worksheet, state, sheetId, screen.rows)
        applyMerges(worksheet, state, sheetId, screen.merges)
      })
      const qualifying = wrapAutoFitRows(
        screen.cells,
        state.file.styles,
        screen.rows,
        sheet.columnWidths,
        sheet.defaultRowHeightFixed,
        resolveDefaultRowHeightPt(state.file, sheet),
        screenRange,
        screen.merges,
      )
      measureWrapAutoFitRows(worksheet, qualifying)
      const sheetKey = `file-${state.file.sha256}:${sheetId}`
      if (result.indexingComplete) {
        const qualifyingWithoutMerges = wrapAutoFitRows(
          screen.cells,
          state.file.styles,
          screen.rows,
          sheet.columnWidths,
          sheet.defaultRowHeightFixed,
          resolveDefaultRowHeightPt(state.file, sheet),
          screenRange,
        )
        const stale = takeContaminatedRows(
          sheetKey,
          qualifyingWithoutMerges,
          qualifying,
          screen.merges,
        )
        resetStaleWrapAutoHeights(
          runtime,
          `file-${state.file.sha256}`,
          worksheet,
          stale.reset,
          screen.rows,
          resolveDefaultRowHeightPt(state.file, sheet),
        )
        measureWrapAutoFitRows(worksheet, stale.remeasure, false)
      } else {
        trackPreIndexMeasuredRows(sheetKey, qualifying)
      }
      if (ops.length === 0) {
        if (result.indexingComplete) {
          await applyConditionalRules(worksheet, state, sheetId, result.conditionalRules)
          applySheetFilter(
            runtime,
            worksheet,
            state,
            sheetId,
            result.autoFilter,
            result.autoFilterColumns,
          )
          applyDataValidations(runtime, state, sheetId, result.dataValidations)
          state.decorationsPendingSheets.delete(sheetId)
        } else {
          state.decorationsPendingSheets.add(sheetId)
        }
      } else {
        state.decorationsPendingSheets.delete(sheetId)
      }
      if (result.indexingComplete) captureSheetFileState(state, sheetId, result)
    }
    const finalOps = state.editJournal.structuralOps.get(sheet.id) ?? []
    state.loadedRanges.set(sheetId, {
      startRow: 0,
      endRow: sheet.rowCount - 1 + netAxisDelta(finalOps, 'row'),
      startColumn: 0,
      endColumn: sheet.columnCount - 1 + netAxisDelta(finalOps, 'column'),
    })
  }
  if (lazyWorkbookRef.current === state) {
    state.flags.preloadComplete = true
    if (state.formulaMode && !isManualCalculation(runtime)) requestFullRecalcAfterStream()
    setMessage(t('appFullyLoaded'))
  }
}
