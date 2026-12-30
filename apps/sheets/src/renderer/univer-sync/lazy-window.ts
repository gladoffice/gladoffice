// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { IRange } from '@univerjs/core'
import type { CellState } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import type { WorkbookRangeResult } from '../../shared/desktop-api'
import { lazySheetScreenExtent } from '../file-cells'
import { changesStructure, plainCellValue } from '../edit-journal'
import {
  type ClosureSheetInput,
  computeFormulaClosure,
  closureFetchRanges,
  cellKey,
} from '../formula-closure'
import { quadraticFormulaError } from '../formula-cost'
import { t, getLang } from '../i18n/locale'
import { formatNumber } from '../i18n/numbers'
import { netAxisDelta, screenToFile } from '../view-transform'
import {
  type UniverRuntime,
  type LazyWorkbookState,
  type UniverWorksheet,
  lazySheetMeta,
  CLOSURE_MAX_CELLS,
  type PinnedClosureCell,
  type ActiveWorkbook,
} from '../univer-state'
import { queueFormulaRecalc, truncatedIndexRetiresEngine, storeFormulaText } from './recalc'
import { loadRange, loadFrozenColumnStrip, wakeRangeWaits } from './range-loading'
import {
  recordRowStyleKeys,
  recordHiddenFileRows,
  sheetRowColStyleKeys,
  hiddenRowsInfo,
} from './row-properties'
import {
  createBufferedRange,
  normalizeVisibleRange,
  recordCachedFormulaValues,
  patchWorksheetRange,
} from './worksheet-patch'
import type { GridCell } from '../held-cells'
import { formulaCellKeepsCache } from './formula-cache'
import { inheritedWrapLookup } from './wrap-autofit'

/**
 * The viewport's scroll anchor as scrollToCell arguments: the scroll state's
 * sheetViewStartRow/Column plus the freeze split round-trips exactly, and on
 * RTL sheets it is the only correct source — getVisibleRange().startColumn is
 * the logically LOWEST visible column there, while scrollToCell (and the lazy
 * streaming anchor) interpret the start column as the viewport's visually-left
 * (highest) logical index.
 */
export function getScrollAnchor(
  workbook: {
    getScrollStateBySheetId(
      sheetId: string,
    ): { sheetViewStartRow?: number; sheetViewStartColumn?: number } | null | undefined | void
  },
  sheet: {
    getSheetId(): string
    getSheet(): { getFreeze(): { xSplit: number; ySplit: number } }
  },
): { row: number; column: number } | null {
  try {
    const scroll = workbook.getScrollStateBySheetId(sheet.getSheetId())
    if (scroll?.sheetViewStartRow == null || scroll.sheetViewStartColumn == null) return null
    const freeze = sheet.getSheet().getFreeze()
    return {
      row: scroll.sheetViewStartRow + freeze.ySplit,
      column: scroll.sheetViewStartColumn + freeze.xSplit,
    }
  } catch {
    // No scroll render controller yet (still booting).
    return null
  }
}

export async function loadVisibleRange(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  worksheet: UniverWorksheet,
  setMessage: (message: string) => void,
  viewportStart?: { row: number; column: number },
  waitForRunning = false,
): Promise<void> {
  const state = lazyWorkbookRef.current
  if (!state) return
  const sheetId = worksheet.getSheetId()
  const sheet = lazySheetMeta(state, sheetId)
  if (!sheet) return
  // Data bounds are screen-space: structural operations shift the extent.
  const ops = state.editJournal.structuralOps.get(sheetId) ?? []
  const screenRowCount = sheet.rowCount + netAxisDelta(ops, 'row')
  const screenColumnCount = sheet.columnCount + netAxisDelta(ops, 'column')
  if (screenRowCount <= 0 || screenColumnCount <= 0) return
  let visible: IRange | null = null
  try {
    visible = worksheet.getVisibleRange()
  } catch {
    // Univer can briefly have no scroll render controller while a workbook is
    // being replaced. The initial file range must still load.
  }
  // getVisibleRange lags the scroll by one render frame; a large jump
  // (name-box goto, hyperlink) produces a single Scroll event whose computed
  // range is the OLD spot — already loaded, so nothing loads and no later
  // event corrects it. Re-anchor at the actual scroll position.
  if (viewportStart) {
    const columnSpan = visible ? visible.endColumn - visible.startColumn : 15
    // On an RTL sheet the scroll state's start column is the viewport's
    // visually-left column — the HIGHEST visible logical index.
    const startColumn = sheet.rightToLeft
      ? Math.max(0, viewportStart.column - columnSpan)
      : viewportStart.column
    visible = {
      startRow: viewportStart.row,
      endRow: viewportStart.row + (visible ? visible.endRow - visible.startRow : 79),
      startColumn,
      endColumn: startColumn + columnSpan,
    }
  }
  const range = createBufferedRange(
    normalizeVisibleRange(visible, screenRowCount, screenColumnCount),
    screenRowCount,
    screenColumnCount,
  )
  await loadRange(
    runtime,
    lazyWorkbookRef,
    worksheet,
    range,
    setMessage,
    false,
    false,
    0,
    null,
    false,
    waitForRunning,
  )
  await loadFrozenColumnStrip(lazyWorkbookRef, worksheet, sheet, range)
  await extendWindowPastHiddenRows(
    runtime,
    lazyWorkbookRef,
    worksheet,
    range,
    setMessage,
    screenRowCount,
  )
}

const HIDDEN_ROW_EXTEND_CELL_CAP = 2_000_000

/// A filtered sheet can hide nearly every physical row, so a physical-row
/// buffer covers almost no visible rows — and collapsing them fires no scroll
/// event, leaving the next visible rows as unloaded blanks (prod: autofilter
/// with 12 visible rows out of 11k). Grow the window geometrically until it
/// holds a viewport's worth of visible rows.
async function extendWindowPastHiddenRows(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  worksheet: UniverWorksheet,
  range: IRange,
  setMessage: (message: string) => void,
  screenRowCount: number,
): Promise<void> {
  const state = lazyWorkbookRef.current
  if (!state) return
  const sheetId = worksheet.getSheetId()
  const sheet = lazySheetMeta(state, sheetId)
  if (!sheet) return
  // Row properties stream in with indexing: right after open the hidden set
  // can still be empty even though the sheet is full of hidden rows.
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (lazyWorkbookRef.current !== state) return
    if ((state.hiddenFileRows.get(sheetId)?.size ?? 0) > 0) break
    if (!state.decorationsPendingSheets.has(sheetId)) return
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
  const targetVisibleRows = range.endRow - range.startRow + 1
  let window = range
  while (lazyWorkbookRef.current === state && window.endRow < screenRowCount - 1) {
    const hidden = state.hiddenFileRows.get(sheetId)
    if (!hidden || hidden.size === 0) return
    const loadedEnd = state.loadedRanges.get(sheetId)?.endRow ?? -1
    const knownEnd = Math.min(window.endRow, loadedEnd)
    let visibleRows = 0
    for (let row = window.startRow; row <= knownEnd; row += 1) {
      if (!hidden.has(row)) visibleRows += 1
    }
    if (visibleRows >= targetVisibleRows) return
    // Budget by the column span the window actually loads, and clamp the
    // doubling to the remaining budget instead of aborting under it.
    const columnSpan = window.endColumn - window.startColumn + 1
    const maxEndRow = Math.min(
      screenRowCount - 1,
      window.startRow + Math.floor(HIDDEN_ROW_EXTEND_CELL_CAP / columnSpan) - 1,
    )
    const nextEnd = Math.min(maxEndRow, window.endRow + (window.endRow - window.startRow + 1))
    if (nextEnd <= window.endRow) return
    window = { ...window, endRow: nextEnd }
    await loadRange(runtime, lazyWorkbookRef, worksheet, window, setMessage)
    await loadFrozenColumnStrip(lazyWorkbookRef, worksheet, sheet, window)
  }
}

/// The one gate between the file and the engine: a formula the engine would not compute as Excel
/// does, or not in time (a foreign xlsx with a distinct-count COUNTIF over 40k rows would freeze on
/// open), stays in the file, and the cell keeps the file's value.
export function holdFormulas(
  state: LazyWorkbookState,
  sheetName: string,
  cells: WorkbookRangeResult['cells'],
): GridCell[] {
  const sheets = state.file.sheets.map(({ name, rowCount, columnCount }) => ({
    name,
    rows: rowCount,
    columns: columnCount,
  }))
  return cells.map((cell) => {
    const { formula, ...rest } = cell
    if (!formula) return cell
    const isHeld =
      formulaCellKeepsCache(cell) || quadraticFormulaError(formula, sheetName, sheets) !== null
    return isHeld ? { ...rest, held: true } : cell
  })
}

/// Streams every sheet's formula list, computes the dependency closure, and
/// — when it fits the budget — installs and pins the closure cells so the
/// formula engine recalculates them live while the workbook keeps streaming.
export async function activateFormulaClosure(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  setMessage: (message: string) => void,
): Promise<void> {
  const state = lazyWorkbookRef.current
  if (!state || state.formulaMode || state.closure.status !== 'idle') return
  state.closure.status = 'pending'
  const giveUp = (): void => {
    if (lazyWorkbookRef.current !== state) return
    state.closure.status = 'unavailable'
    // Cache-mode fallback starts NOW, not at the first edit: the file's
    // cached values may be stale or poisoned (saved by an earlier broken
    // session) and would otherwise display until the user edits something.
    queueFormulaRecalc(runtime, lazyWorkbookRef, setMessage)
  }

  const inputs: ClosureSheetInput[] = []
  for (const sheet of state.file.sheets) {
    const deadline = Date.now() + 180_000
    for (;;) {
      if (lazyWorkbookRef.current !== state) return
      let result
      try {
        result = await window.desktopApi.readWorkbookFormulas({
          sessionId: state.file.sessionId,
          sheetId: sheet.id,
        })
      } catch {
        return giveUp()
      }
      if (result.truncated) {
        recordCachedFormulaValues(state, sheet.id, result.cells)
        if (truncatedIndexRetiresEngine(state)) state.recalc.engineOverBudget = true
        return giveUp()
      }
      if (result.indexingComplete) {
        storeFormulaText(state, sheet.id, result.cells)
        recordCachedFormulaValues(state, sheet.id, result.cells)
        inputs.push({
          id: sheet.id,
          name: sheet.name,
          rowCount: sheet.rowCount,
          columnCount: sheet.columnCount,
          formulas: result.cells.flatMap((cell) =>
            cell.formula ? [{ row: cell.row, column: cell.column, formula: cell.formula }] : [],
          ),
        })
        break
      }
      if (Date.now() > deadline) return giveUp()
      await new Promise((resolve) => setTimeout(resolve, 400))
    }
  }
  if (inputs.every((sheet) => sheet.formulas.length === 0)) return giveUp()
  const closure = computeFormulaClosure(inputs, CLOSURE_MAX_CELLS)
  if (!closure.ok) return giveUp()
  // Structural edits made while analyzing would shift the coordinates the
  // closure was computed in.
  if ([...state.editJournal.structuralOps.values()].some(changesStructure)) return giveUp()
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!workbook) return giveUp()

  for (const [sheetId, cells] of closure.cellsBySheet) {
    const worksheet = workbook.getSheetBySheetId(sheetId)
    const sheetMeta = state.file.sheets.find((candidate) => candidate.id === sheetId)
    if (!worksheet || !sheetMeta) continue
    const pinned = new Map<string, PinnedClosureCell>()
    for (const range of closureFetchRanges(cells)) {
      let result
      try {
        result = await window.desktopApi.readWorkbookRange({
          sessionId: state.file.sessionId,
          sheetId,
          range,
        })
      } catch {
        return giveUp()
      }
      if (lazyWorkbookRef.current !== state) return
      // Same hazard as the pre-install guard: a structural edit landing while
      // the read was in flight shifts screen coordinates, so this file-space
      // result (and its pinned keys) would install at stale positions. Drop
      // pins from already-installed sheets too — a partial closure must not
      // keep re-applying on eviction.
      if ([...state.editJournal.structuralOps.values()].some(changesStructure)) {
        state.closure.pinned.clear()
        return giveUp()
      }
      const picked = result.cells.filter((cell) => cells.has(cellKey(cell.row, cell.column)))
      recordCachedFormulaValues(state, sheetId, picked)
      const wanted = holdFormulas(state, sheetMeta.name, picked)
      recordRowStyleKeys(state, sheetId, result.rows)
      recordHiddenFileRows(state, sheetId, result.rows, range)
      patchWorksheetRange(
        worksheet,
        undefined,
        range,
        wanted,
        state.file.styles,
        [],
        sheetMeta.tables,
        sheetMeta.pivotTables,
        sheetMeta.freeze,
        true,
        state.editJournal,
        undefined,
        undefined,
        undefined,
        sheetRowColStyleKeys(state, sheetId),
        inheritedWrapLookup(state.file.styles, result.rows, sheetMeta.columnWidths),
        hiddenRowsInfo(state, sheetId),
      )
      // Re-pinning must not revive a formula the install kept cache-only.
      for (const cell of wanted) {
        pinned.set(
          `${cell.row}:${cell.column}`,
          cell.formula ? { f: cell.formula, v: cell.value } : { v: cell.value },
        )
      }
    }
    state.closure.pinned.set(sheetId, pinned)
  }
  state.closure.status = 'active'
  // a formula typed meanwhile may read what the closure left out
  queueFormulaRecalc(runtime, lazyWorkbookRef, setMessage)
  setMessage(t('appClosureActive', { count: formatNumber(closure.formulaCount, getLang()) }))
}

export function clearLazyState(state: LazyWorkbookState | null): void {
  if (!state) return
  for (const timer of state.retryTimers.values()) clearTimeout(timer)
  state.retryTimers.clear()
  state.loadingKeys.clear()
  wakeRangeWaits(state)
  state.loadedRanges.clear()
}

/// Reads a cell's current content for AI previews and drift checks.
export function lazyCellReader(worksheet: UniverWorksheet): (address: string) => CellState {
  return (address) => {
    const range = worksheet.getRange(address)
    const formula = range.getFormula()
    const value = range.getValue() ?? null
    // getValue() reads the view model, where numfmt interceptors have
    // replaced dates/formatted numbers with display strings; keep the raw
    // model value alongside for type-sensitive consumers (find_replace).
    // Rich-text cells have no plain v (and no display v either — rendering
    // reads the p document directly): take the dataStream, minus the
    // document-terminating \r\n that would break wholeCell matches.
    const rawCell = range.getCellDatas()[0]?.[0]
    const richStream = rawCell?.p?.body?.dataStream
    // paragraph breaks (\r) become \n, matching extractRichText and typed text
    const richText =
      typeof richStream === 'string' ? richStream.replace(/\r\n$/, '').replace(/\r/g, '\n') : null
    const rawValue = (plainCellValue(rawCell?.v, rawCell?.t) ?? richText) as CellState['rawValue']
    // Formula cells also carry their computed value (the AI needs to see results
    // and error values like #REF!/#DIV/0!; drift checks compare only formula
    // text for formula cells, see planStillMatches)
    if (formula) return { value, formula, rawValue }
    return { value, rawValue }
  }
}

/// Sheet-aware variant: operations carry their own sheetId, which may differ
/// from the active sheet — resolve (and cache) the target worksheet per read.
export function lazyWorkbookCellReader(
  workbook: ActiveWorkbook,
): (address: string, sheetId: string) => CellState {
  const readers = new Map<string, (address: string) => CellState>()
  return (address, sheetId) => {
    let reader = readers.get(sheetId)
    if (!reader) {
      const worksheet = workbook.getSheetBySheetId(sheetId)
      if (!worksheet) throw new Error(`Unknown sheet: ${sheetId}`)
      reader = lazyCellReader(worksheet)
      readers.set(sheetId, reader)
    }
    return reader(address)
  }
}

/// Range-level variant of lazyCellEditable for bulk ops (fill_range / large
/// clear_range): checking the four corners is not enough because a range can
/// straddle the loaded region and the beyond-extent area with unloaded rows
/// in between — clamp to the file extent first, then require containment.
export function lazyRangeEditable(
  state: LazyWorkbookState,
  sheetId: string,
  bounds: { startRow: number; endRow: number; startColumn: number; endColumn: number },
): boolean {
  if (state.flags.preloadComplete) return true
  const extent = lazySheetScreenExtent(state, sheetId)
  if (!extent) return true
  const inExtentEndRow = Math.min(bounds.endRow, extent.rows - 1)
  const inExtentEndColumn = Math.min(bounds.endColumn, extent.columns - 1)
  // Entirely beyond the data extent: nothing left to stream in.
  if (inExtentEndRow < bounds.startRow || inExtentEndColumn < bounds.startColumn) return true
  // Rows/columns inserted this session are journal-owned — nothing streams
  // into them, so only the file-backed remainder needs the loaded window.
  // (A range fully inside an inserted column, like a fill source written
  // this session, is editable regardless of where the window sits.)
  const ops = state.editJournal.structuralOps.get(sheetId) ?? []
  const fileBackedSpan = (
    axis: 'row' | 'column',
    start: number,
    end: number,
  ): { start: number; end: number } | null => {
    if (ops.length === 0) return { start, end }
    let first = -1
    let last = -1
    for (let position = start; position <= end; position += 1) {
      if (screenToFile(ops, axis, position) === null) continue
      if (first === -1) first = position
      last = position
    }
    return first === -1 ? null : { start: first, end: last }
  }
  const rows = fileBackedSpan('row', bounds.startRow, inExtentEndRow)
  const columns = fileBackedSpan('column', bounds.startColumn, inExtentEndColumn)
  if (rows === null || columns === null) return true
  const loaded = state.loadedRanges.get(sheetId)
  return (
    loaded !== undefined &&
    rows.start >= loaded.startRow &&
    rows.end <= loaded.endRow &&
    columns.start >= loaded.startColumn &&
    columns.end <= loaded.endColumn
  )
}

/// Mirrors the BeforeSheetEditStart streaming guard for AI-planned cells.
export function lazyCellEditable(
  state: LazyWorkbookState,
  sheetId: string,
  row: number,
  column: number,
): boolean {
  if (state.flags.preloadComplete) return true
  const extent = lazySheetScreenExtent(state, sheetId)
  if (!extent) return true
  if (row >= extent.rows || column >= extent.columns) return true
  const ops = state.editJournal.structuralOps.get(sheetId) ?? []
  const journalOwned =
    ops.length > 0 &&
    (screenToFile(ops, 'row', row) === null || screenToFile(ops, 'column', column) === null)
  if (journalOwned) return true
  const loaded = state.loadedRanges.get(sheetId)
  return (
    loaded !== undefined &&
    row >= loaded.startRow &&
    row <= loaded.endRow &&
    column >= loaded.startColumn &&
    column <= loaded.endColumn
  )
}
