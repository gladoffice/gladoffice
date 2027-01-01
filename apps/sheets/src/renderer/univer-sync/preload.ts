// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { notifyCfStreamWindow } from '../cf-formula-fold'
import { keepActiveSheet } from '../sheet-focus'
import type { IRange } from '@univerjs/core'
import { parseRange, rangeCellCount } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { t } from '../i18n/locale'
import { fileRangeToScreenRanges } from '../view-transform'
import type { WorkbookRangeResult } from '../../shared/desktop-api'
import { lastOperation } from '../edit-journal-moves'
import { lazySheetScreenExtent } from '../file-cells'
import { readSheetRangeMapped, type MappedRangeRead } from './sidecar-read'
import type { UniverRuntime, LazyWorkbookState } from '../univer-state'
import { isManualCalculation } from '../calc-options'
import { requestFullRecalcAfterStream } from '../formula-stream-hold'
import { resolveDefaultRowHeightPt } from './load'
import { holdFormulas } from './lazy-window'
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
import type { GridCell } from '../held-cells'
import {
  inheritedWrapLookup,
  wrapAutoFitRows,
  measureWrapAutoFitRows,
  takeContaminatedRows,
  resetStaleWrapAutoHeights,
  trackPreIndexMeasuredRows,
} from './wrap-autofit'
import { installDecorations } from './decorations'
import { forgetShownRanges, noteShownRange } from './shown-cells'
import { shareRows } from './grid-filters'

/// Record the follower cells of legacy CSE array formulas: every cell
/// a master's `<f t="array" ref>` covers except the master itself. Masters
/// sit at the range's top-left, so ascending row-block order sees each master
/// before its followers. Coordinates are screen-space (mapped through `ops`).
/// `true` for those of a master that is held, which never spills here again, or
/// that keeps its area (fixed-arrays.ts): they keep the file's values too.
export function collectArrayFollowers(
  followers: Map<string, boolean>,
  cells: readonly GridCell[],
  ops: Parameters<typeof fileRangeToScreenRanges>[0],
): void {
  for (const cell of cells) {
    if (!cell.arrayRef || !(cell.formula || cell.held)) continue
    const isHeld = cell.held === true || cell.arrayFixed === true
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
          followers.set(`${row}:${column}`, isHeld)
        }
      }
    }
  }
}

/** Whether a name, a rule or a list computes, and does not only point at cells or hold values. */
const isComputed = (text: string) =>
  /[-+*/^&<>=(]/.test(text.replace(/'[^']*'|"[^"]*"/g, '').replace(/^=?(-(?=[\d.]+$))?/, ''))

/** Whether anything in this part of a sheet computes. The text a "contains" rule is stored with
 *  says the same as the rule. */
const computes = ({ cells, conditionalRules, dataValidations }: WorkbookRangeResult) =>
  cells.some(({ formula }) => formula) ||
  // a rule with its style beside it is in the extension list because it reads another sheet
  conditionalRules.some(({ dxf }) => dxf) ||
  [
    ...conditionalRules.flatMap(({ ruleType, formulas, cfvos }) => [
      ...(/^(expression|cellIs)$/.test(ruleType) ? formulas : []),
      ...cfvos.map(({ value = '' }) => value),
    ]),
    ...dataValidations.flatMap(({ formulas }) => formulas),
  ].some(isComputed)

/// Formula mode: pull every sheet block by block and patch cells with their
/// formulas so Univer's engine recalculates the whole workbook locally.
export async function preloadEntireWorkbook(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  setMessage: (message: string) => void,
): Promise<void> {
  const state = lazyWorkbookRef.current
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!state || !workbook) return
  forgetShownRanges(state)
  state.flags.preloadRunning = true
  try {
    do {
      state.flags.loadAgain = state.flags.preloadComplete = false
      await preloadEntireWorkbookInner(runtime, state, workbook, lazyWorkbookRef, setMessage)
    } while (state.flags.loadAgain && lazyWorkbookRef.current === state)
  } finally {
    state.flags.preloadRunning = false
  }
  if (!state.flags.pastGrid || lazyWorkbookRef.current !== state) return
  if (!state.flags.preloadComplete) state.flags.pastGrid = 'none'
  await (await import('../calc-settle')).calculateNowApplied(runtime)
  if (state.flags.preloadComplete) state.flags.pastGrid = undefined
}

/** `preloadEntireWorkbook` for who does not wait, unless it is done or under way. */
export function loadEntireWorkbook(...args: Parameters<typeof preloadEntireWorkbook>): void {
  const [, { current }, setMessage] = args
  if (!current || current.flags.preloadComplete || current.flags.preloadRunning) return
  setMessage(t('appFullLoadRunning'))
  void preloadEntireWorkbook(...args)
}

async function preloadEntireWorkbookInner(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  workbook: NonNullable<ReturnType<UniverRuntime['univerAPI']['getActiveWorkbook']>>,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  setMessage: (message: string) => void,
): Promise<void> {
  let isPlain = !state.file.definedNames.some(({ formula }) => isComputed(formula))
  const before = lastOperation()
  // the rules come, and cells that moved can be read, once the whole sheet is indexed
  const isIndexed = ({ raw, fileEndRow }: MappedRangeRead) =>
    raw.indexingComplete ||
    (state.formulaMode &&
      state.editJournal.structuralOps.size === 0 &&
      (raw.indexedThroughRow ?? -1) >= fileEndRow)
  for (const sheet of state.file.sheets) {
    const worksheet = workbook.getSheetBySheetId(sheet.id)
    // an Undo may bring the sheet back, and nobody has looked for its formulas
    isPlain &&= !!worksheet
    if (!worksheet) continue
    const sheetId = sheet.id
    const extent = lazySheetScreenExtent(state, sheetId)!
    const rows = Math.min(extent.rows, worksheet.getMaxRows())
    const columns = Math.min(extent.columns, worksheet.getMaxColumns())
    const rowsPerBlock = Math.max(1, Math.floor(SIDECAR_RANGE_CELL_LIMIT / columns))
    const arrayFollowers = new Map<string, boolean>()
    for (let startRow = 0; startRow < rows; startRow += rowsPerBlock) {
      if (lazyWorkbookRef.current !== state) return
      const screenRange: IRange = {
        startRow,
        endRow: Math.min(rows - 1, startRow + rowsPerBlock - 1),
        startColumn: 0,
        endColumn: columns - 1,
      }
      let mapped
      try {
        mapped = await readSheetRangeMapped(state, sheetId, screenRange, sheet)
        for (let guard = 0; guard < 400 && mapped && !isIndexed(mapped); guard += 1) {
          await new Promise((resolve) => setTimeout(resolve, 150))
          mapped = await readSheetRangeMapped(state, sheetId, screenRange, sheet)
        }
      } catch (error: unknown) {
        if (lazyWorkbookRef.current === state)
          setMessage(error instanceof Error ? error.message : t('appReadRangeFailed'))
        return
      }
      if (lazyWorkbookRef.current !== state) return
      const result = mapped?.raw
      if (result) isPlain &&= !computes(result) && result.indexingComplete
      const ops = state.editJournal.structuralOps.get(sheetId) ?? []
      // rows inserted in the session have nothing of the file, only the edits
      const screen = mapped?.screen ?? { cells: [], rows: [], merges: [], hyperlinks: [] }
      if (state.formulaMode) recordCachedFormulaValues(state, sheetId, screen.cells)
      // Value mode installs cached results (like loadRange): live formulas
      // belong to the sidecar there, and a formula install would detach them
      // and storm Univer's engine.
      const installable = state.formulaMode
        ? holdFormulas(state, sheet.name, screen.cells)
        : screen.cells
      if (state.formulaMode) collectArrayFollowers(arrayFollowers, installable, ops)
      recordRowStyleKeys(state, sheetId, screen.rows)
      recordHiddenFileRows(state, sheetId, screen.rows, screenRange)
      notifyCfStreamWindow(sheetId, screenRange.startRow, screenRange.endRow)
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
      noteShownRange(state, sheetId, screenRange)
      // Every mode needs formulaText for the formula bar (see loadRange):
      // value-mode cells install cached results with no `f` in the grid, and
      // after the preload declares full loadedRanges no later viewport load
      // will harvest it.
      if (result) storeFormulaText(state, sheetId, result.cells)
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
      if (!result) continue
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
      await installDecorations(runtime, worksheet, state, sheetId, result)
      if (result.indexingComplete) captureSheetFileState(state, sheetId, result)
    }
    const loaded = { startRow: 0, endRow: rows - 1, startColumn: 0, endColumn: columns - 1 }
    state.loadedRanges.set(sheetId, loaded)
  }
  // cells that moved meanwhile may have gone from a block still to read into one already read
  state.flags.loadAgain ||= lastOperation() !== before
  if (lazyWorkbookRef.current === state && !state.flags.loadAgain) {
    state.flags.preloadComplete = true
    for (const { id } of state.file.sheets) shareRows(runtime, state, id)
    // the engine has all there is to calculate, as in a small workbook
    state.formulaMode ||= isPlain
    if (state.formulaMode && !isManualCalculation(runtime)) requestFullRecalcAfterStream()
    setMessage(t('appFullyLoaded'))
  }
}
