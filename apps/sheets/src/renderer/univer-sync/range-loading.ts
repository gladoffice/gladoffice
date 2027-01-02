// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { notifyCfStreamWindow } from '../cf-formula-fold'
import { lazySheetScreenExtent } from '../file-cells'
import { keepActiveSheet } from '../sheet-focus'
import type { IRange, ICellData } from '@univerjs/core'
import type { WorkbookFile, WorkbookRangeResult } from '../../shared/desktop-api'
import { t, getLang } from '../i18n/locale'
import { formatNumber } from '../i18n/numbers'
import { mapProtectedRanges, targetNow } from '../moved-file-state'
import {
  type LazyWorkbookState,
  type UniverWorksheet,
  journalSuppression,
  loadAutoHeightSuppression,
  type UniverRuntime,
  lazySheetMeta,
} from '../univer-state'
import { resolveDefaultRowHeightPt } from './load'
import { holdFormulas, loadVisibleRange } from './lazy-window'
import { readSheetRangeMapped, type MappedRangeRead } from './sidecar-read'
import { queueFormulaRecalc, storeFormulaText } from './recalc'
import {
  recordRowStyleKeys,
  recordHiddenFileRows,
  sheetRowColStyleKeys,
  hiddenRowsInfo,
  applyRowProperties,
} from './row-properties'
import {
  recordCachedFormulaValues,
  patchWorksheetRange,
  applyMerges,
  patchWorksheetRangeInner,
  applyPinnedOverlay,
  applyJournalOverlay,
  gridFormulaResults,
  containsRange,
  isActiveSheet,
} from './worksheet-patch'
import {
  inheritedWrapLookup,
  wrapAutoFitRows,
  measureWrapAutoFitRows,
  trackPreIndexMeasuredRows,
  wrapMeasureGate,
  wrapCoverage,
  coverageGaps,
  coverWrapRows,
  wrapAutoFitCells,
  wrapRowsOutsideCoverage,
  takeContaminatedRows,
  resetStaleWrapAutoHeights,
} from './wrap-autofit'
import { installDecorations } from './decorations'
import { noteShownRange } from './shown-cells'

/// More frozen rows and columns than these never fit on a screen.
const FROZEN_ON_SCREEN = 200

/// The frozen columns and rows the viewport range does not cover: the part of each beside it, and
/// their corner, read separately and kept, as nothing evicts them.
export async function loadFrozenStrips(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  worksheet: UniverWorksheet,
  sheet: WorkbookFile['sheets'][number],
  viewportRange: IRange,
): Promise<void> {
  const state = lazyWorkbookRef.current
  if (!state || state.flags.preloadComplete) return
  const { frozenColumns = 0, frozenRows = 0 } = sheet.freeze ?? {}
  const before = (frozen: number, start: number) => Math.min(frozen, start, FROZEN_ON_SCREEN) - 1
  const columns = { startColumn: 0, endColumn: before(frozenColumns, viewportRange.startColumn) }
  const rows = { startRow: 0, endRow: before(frozenRows, viewportRange.startRow) }
  const strips: IRange[] = [
    { ...viewportRange, ...columns },
    { ...viewportRange, ...rows },
    { ...rows, ...columns },
  ].filter(({ endRow, endColumn }) => endRow >= 0 && endColumn >= 0)
  if (strips.length === 0) return
  const sheetId = worksheet.getSheetId()
  // once more when the sheet is indexed: its merges come at the end of its part
  const isIndexing = state.decorationsPendingSheets.has(sheetId)
  const stripKey = JSON.stringify([strips, isIndexing])
  if (state.frozenStripKeys.get(sheetId) === stripKey) return
  state.frozenStripKeys.set(sheetId, stripKey)
  for (const strip of strips)
    await loadFrozenStrip(runtime, lazyWorkbookRef, worksheet, sheet, strip)
}

/// The cells of a read, which both the scrolled window and a part of the frozen panes install.
function installCells(
  worksheet: UniverWorksheet,
  state: LazyWorkbookState,
  sheet: WorkbookFile['sheets'][number],
  { screen }: MappedRangeRead,
  range: IRange,
  previousRange?: IRange,
): void {
  const sheetId = worksheet.getSheetId()
  if (state.formulaMode) recordCachedFormulaValues(state, sheetId, screen.cells)
  recordRowStyleKeys(state, sheetId, screen.rows)
  recordHiddenFileRows(state, sheetId, screen.rows, range)
  patchWorksheetRange(
    worksheet,
    previousRange,
    range,
    state.formulaMode ? holdFormulas(state, sheet.name, screen.cells) : screen.cells,
    state.file.styles,
    screen.hyperlinks,
    sheet.tables,
    sheet.pivotTables,
    sheet.freeze,
    state.formulaMode,
    state.editJournal,
    state.closure.pinned.get(sheetId),
    state.recalc.overlay.get(sheetId),
    undefined,
    sheetRowColStyleKeys(state, sheetId),
    inheritedWrapLookup(state.file.styles, screen.rows, sheet.columnWidths),
    hiddenRowsInfo(state, sheetId),
  )
}

/// What a read brings beside its cells.
function installRowsAndMerges(
  runtime: UniverRuntime,
  worksheet: UniverWorksheet,
  state: LazyWorkbookState,
  { raw, screen }: MappedRangeRead,
): void {
  const sheetId = worksheet.getSheetId()
  // Every mode needs formulaText for the formula bar: formulaMode for
  // cache-only (defined-name) cells, value mode because streamed cells
  // carry no `f` in the grid at all — without the harvest a formula cell
  // shows only its cached value.
  storeFormulaText(state, sheetId, raw.cells)
  recordHyperlinks(state, sheetId, screen.hyperlinks)
  keepActiveSheet(worksheet, () => {
    applyRowProperties(runtime, worksheet, state, sheetId, screen.rows)
    applyMerges(worksheet, state, sheetId, screen.merges)
  })
}

async function loadFrozenStrip(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  worksheet: UniverWorksheet,
  sheet: WorkbookFile['sheets'][number],
  stripRange: IRange,
): Promise<void> {
  const state = lazyWorkbookRef.current
  if (!state) return
  const sheetId = worksheet.getSheetId()
  try {
    const mapped = await readSheetRangeMapped(state, sheetId, stripRange, sheet)
    if (lazyWorkbookRef.current !== state || !mapped) {
      state.frozenStripKeys.delete(sheetId)
      return
    }
    const availableEndRow =
      mapped.indexedThroughScreen === null
        ? null
        : Math.min(mapped.indexedThroughScreen, stripRange.endRow)
    if (availableEndRow === null || availableEndRow < stripRange.startRow) {
      // Not indexed that far yet: without the rollback this strip would be
      // marked done and the frozen columns would stay blank forever.
      state.frozenStripKeys.delete(sheetId)
      return
    }
    const stripPatchRange = { ...stripRange, endRow: availableEndRow }
    installCells(worksheet, state, sheet, mapped, stripPatchRange)
    installRowsAndMerges(runtime, worksheet, state, mapped)
    const stripQualifying = wrapAutoFitRows(
      mapped.screen.cells,
      state.file.styles,
      mapped.screen.rows,
      sheet.columnWidths,
      sheet.defaultRowHeightFixed,
      resolveDefaultRowHeightPt(state.file, sheet),
      stripPatchRange,
      mapped.screen.merges,
    )
    measureWrapAutoFitRows(worksheet, stripQualifying)
    trackPreIndexMeasuredRows(`file-${state.file.sha256}:${sheetId}`, stripQualifying)
  } catch {
    state.frozenStripKeys.delete(sheetId)
  }
}

/// Upper bound on the cells one across-sheet re-measure may request; past it
/// (a sheet whose dimension runs to XFD) the window measure stands.
const WRAP_REMEASURE_CELL_CAP = 200_000

/// Excel fits an auto row over every cell in it, but a streamed window only
/// installs its own columns, so on a wide sheet a row whose tallest wrap cell
/// sits past the window is fit short — a frozen header whose wrapped labels
/// start at column Q stays at the height of the labels near column A. Once
/// indexing is complete, fetch the columns outside the resident window for
/// the window's wrap rows, measure with them installed, and evict them again:
/// the height survives eviction. Frozen rows keep the cells (the window
/// patcher never evicts them either), so a scrolled header is no longer
/// blank there.
async function remeasureWrapRowsAcrossSheet(
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  worksheet: UniverWorksheet,
  state: LazyWorkbookState,
  sheet: WorkbookFile['sheets'][number],
  window: IRange,
  qualifying: readonly number[],
  owner: string | undefined,
): Promise<void> {
  if (state.flags.preloadRunning || state.flags.preloadComplete) return
  const sheetId = worksheet.getSheetId()
  if (!wrapMeasureGate.ready) {
    // Deferred past the Rendered gate: by then the load that asked has
    // finished, so ownership means "no load in flight".
    wrapMeasureGate.deferred.push(() => {
      void remeasureWrapRowsAcrossSheet(
        lazyWorkbookRef,
        worksheet,
        state,
        sheet,
        window,
        qualifying,
        undefined,
      )
    })
    return
  }
  const lastColumn = sheet.columnCount - 1
  const coverage = wrapCoverage(state, sheetId)
  const rows = qualifying.filter((row) => coverageGaps(coverage.get(row), 0, lastColumn).length > 0)
  if (rows.length === 0) return
  // Everything resident sits inside the loaded range (plus frozen strips and
  // pinned cells, which the eviction below skips); only its complement may be
  // installed and wiped.
  const loaded = state.loadedRanges.get(sheetId)
  const resident = loaded
    ? {
        startColumn: Math.min(window.startColumn, loaded.startColumn),
        endColumn: Math.max(window.endColumn, loaded.endColumn),
      }
    : window
  const frozenRows = sheet.freeze?.frozenRows ?? 0
  const frozenColumns = sheet.freeze?.frozenColumns ?? 0
  // Frozen columns are the strip loader's (resident, with session edits
  // applied) whenever the window starts past them: never re-install those.
  const bands = coverageGaps(
    [
      [resident.startColumn, resident.endColumn],
      [0, frozenColumns - 1],
    ],
    0,
    lastColumn,
  )
  if (bands.length === 0) {
    coverWrapRows(coverage, rows, 0, lastColumn)
    return
  }
  const bandWidth = bands.reduce((sum, [from, to]) => sum + to - from + 1, 0)
  const requested = (runs: Array<[number, number]>): number =>
    runs.reduce((sum, [from, to]) => sum + (to - from + 1) * bandWidth, 0)
  let runs = groupRowRuns(rows, 40)
  if (requested(runs) > WRAP_REMEASURE_CELL_CAP) runs = groupRowRuns(rows, 0)
  // Over budget: leave the rows uncovered so a later window that brings
  // their columns still measures them.
  if (requested(runs) > WRAP_REMEASURE_CELL_CAP) return
  const reads: Array<{ range: IRange; mapped: MappedRangeRead }> = []
  for (const [startRow, endRow] of runs) {
    for (const [startColumn, endColumn] of bands) {
      const range = { startRow, endRow, startColumn, endColumn }
      const mapped = await readSheetRangeMapped(state, sheetId, range, sheet)
      // A newer load owns the sheet now: its own indexing-complete pass
      // repeats this, and evicting around a moved window would blank live
      // cells.
      if (
        lazyWorkbookRef.current !== state ||
        state.loadingKeys.get(sheetId) !== owner ||
        state.loadedRanges.get(sheetId) !== loaded
      ) {
        return
      }
      if (mapped) reads.push({ range, mapped })
    }
  }
  if (reads.length === 0) return
  const pinned = state.closure.pinned.get(sheetId)
  const pinnedKeys = pinned?.size ? new Set(pinned.keys()) : undefined
  const suppressed = (run: () => void): void => {
    journalSuppression.active = true
    loadAutoHeightSuppression.active = true
    try {
      keepActiveSheet(worksheet, run)
    } finally {
      journalSuppression.active = false
      loadAutoHeightSuppression.active = false
    }
  }
  // Merges first: Univer's measure skips merged cells only once it knows
  // them, and a merged label measured at its anchor column's width would
  // invent a multi-line height this row then keeps.
  const frozenPart = (range: IRange): IRange => ({
    ...range,
    endRow: Math.min(range.endRow, frozenRows - 1),
  })
  const lastResults = new Map(
    reads.flatMap(({ range }) =>
      range.startRow < frozenRows
        ? [...gridFormulaResults(worksheet, state.editJournal, frozenPart(range))]
        : [],
    ),
  )
  keepActiveSheet(worksheet, () => {
    for (const { mapped } of reads) applyMerges(worksheet, state, sheetId, mapped.screen.merges)
  })
  suppressed(() => {
    for (const { range, mapped } of reads) {
      patchWorksheetRangeInner(
        worksheet,
        undefined,
        range,
        state.formulaMode
          ? holdFormulas(state, sheet.name, mapped.screen.cells)
          : mapped.screen.cells,
        state.file.styles,
        sheet.tables,
        sheet.pivotTables,
        sheet.freeze,
        state.formulaMode,
        undefined,
        sheetRowColStyleKeys(state, sheetId),
        inheritedWrapLookup(state.file.styles, mapped.screen.rows, sheet.columnWidths),
        pinnedKeys,
        hiddenRowsInfo(state, sheetId),
        state.editJournal,
      )
    }
  })
  measureWrapAutoFitRows(worksheet, rows)
  suppressed(() => {
    for (const { range } of reads) {
      const clearStartRow = Math.max(range.startRow, frozenRows)
      const clearStartColumn = Math.max(range.startColumn, frozenColumns)
      if (clearStartRow <= range.endRow && clearStartColumn <= range.endColumn) {
        const clearRows = range.endRow - clearStartRow + 1
        const clearColumns = range.endColumn - clearStartColumn + 1
        const wipe: ICellData[][] = Array.from({ length: clearRows }, (_unused, rowOffset) =>
          Array.from({ length: clearColumns }, (_unusedColumn, columnOffset) =>
            pinnedKeys?.has(`${clearStartRow + rowOffset}:${clearStartColumn + columnOffset}`)
              ? {}
              : { v: null, f: null, si: null, p: null, s: null, t: null, custom: null },
          ),
        )
        worksheet.getRange(clearStartRow, clearStartColumn, clearRows, clearColumns).setValues(wipe)
      }
      if (range.startRow < frozenRows) {
        // Kept resident like any installed window: session edits win.
        const kept = frozenPart(range)
        const overlay = state.recalc.overlay.get(sheetId)
        if (overlay?.size) applyPinnedOverlay(worksheet, overlay, undefined, kept)
        applyJournalOverlay(worksheet, state.editJournal, kept, lastResults)
      }
    }
  })
  coverWrapRows(coverage, rows, 0, lastColumn)
}

/// Sorted rows -> inclusive runs, bridging gaps of at most `maxGap` rows so a
/// sparse set costs a few reads instead of one per row.
export function groupRowRuns(rows: readonly number[], maxGap: number): Array<[number, number]> {
  const runs: Array<[number, number]> = []
  for (const row of rows) {
    const last = runs[runs.length - 1]
    if (last && row - last[1] <= maxGap + 1) last[1] = row
    else runs.push([row, row])
  }
  return runs
}

/// How many consecutive no-progress polls (250ms apart) a blocking AI load
/// tolerates before giving up. Progress resets the counter: a load keeps
/// waiting as long as background indexing is still advancing toward the
/// requested rows, however long that takes — only a stalled stream fails.
const INDEX_WAIT_STALL_LIMIT = 40

/// Pure wait policy for blocking loads on a still-indexing workbook: returns
/// the next stall count, or null to give up. Any forward movement of the
/// indexer resets the count; only consecutive stalls accumulate.
export function nextIndexWaitStall(
  stalls: number,
  lastIndexedRow: number | null,
  indexedThroughRow: number | null,
): number | null {
  const progressed =
    indexedThroughRow !== null && (lastIndexedRow === null || indexedThroughRow > lastIndexedRow)
  const next = progressed ? 0 : stalls + 1
  return next >= INDEX_WAIT_STALL_LIMIT ? null : next
}

/// Loads waiting for a read another caller has on its way.
const rangeWaits = new WeakMap<LazyWorkbookState, Set<() => void>>()

/// Lets every waiting load look again: a read ended, or the workbook closed.
export function wakeRangeWaits(state: LazyWorkbookState): void {
  const waits = rangeWaits.get(state)
  rangeWaits.delete(state)
  for (const wake of waits ?? []) wake()
}

async function rangeReadEnded(
  state: LazyWorkbookState,
  sheetId: string,
  requestKey: string,
): Promise<void> {
  while (state.loadingKeys.get(sheetId) === requestKey) {
    await new Promise<void>((wake) => {
      const waits = rangeWaits.get(state) ?? new Set()
      rangeWaits.set(state, waits.add(wake))
    })
  }
}

/// A full preload owns what the grid holds, while it runs and ever after: a window that evicted the
/// one before would blank cells formulas read, and its smaller range would have them read again.
const ownsAllCells = ({ flags }: LazyWorkbookState) => flags.preloadRunning || flags.preloadComplete

/// A range already on its way is not read twice: a scroll returns at once, `waitForRunning`
/// (the opening) waits for that read, and `waitForRequestedRange` then reads what it left out.
export async function loadRange(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  worksheet: UniverWorksheet,
  range: IRange,
  setMessage: (message: string) => void,
  isRetry = false,
  waitForRequestedRange = false,
  waitStalls = 0,
  lastIndexedRow: number | null = null,
  bulk = false,
  waitForRunning = false,
): Promise<void> {
  const state = lazyWorkbookRef.current
  if (!state) return
  const sheetId = worksheet.getSheetId()
  const loaded = state.loadedRanges.get(sheetId)
  // A range loaded before the sidecar finished indexing came without the
  // sheet's decorations (conditional formats, filters, validations) — those
  // only exist post-indexing. Keep reading until a post-indexing result
  // lands, or the decorations starve forever behind this early return.
  if (
    !isRetry &&
    loaded &&
    (state.flags.preloadComplete || containsRange(loaded, range)) &&
    !state.decorationsPendingSheets.has(sheetId)
  ) {
    return
  }
  const requestKey = `${range.startRow}:${range.endRow}:${range.startColumn}:${range.endColumn}`
  if (!isRetry && state.loadingKeys.get(sheetId) === requestKey) {
    if (!waitForRunning && !waitForRequestedRange) return
    await rangeReadEnded(state, sheetId, requestKey)
    if (!waitForRequestedRange || lazyWorkbookRef.current !== state) return
    return loadRange(
      runtime,
      lazyWorkbookRef,
      worksheet,
      range,
      setMessage,
      false,
      true,
      waitStalls,
      lastIndexedRow,
      bulk,
    )
  }
  const previousTimer = state.retryTimers.get(sheetId)
  if (previousTimer) clearTimeout(previousTimer)
  state.retryTimers.delete(sheetId)
  state.loadingKeys.set(sheetId, requestKey)

  try {
    const sheetMeta = lazySheetMeta(state, sheetId)
    if (!sheetMeta) return
    const mapped = await readSheetRangeMapped(state, sheetId, range, sheetMeta)
    if (lazyWorkbookRef.current !== state || state.loadingKeys.get(sheetId) !== requestKey) {
      return
    }
    if (!mapped) {
      // The whole range is journal-owned (inserted this session): nothing
      // streams into it, but cells written there may have been evicted by an
      // earlier window move — replay them from the journal, or reads see
      // ghosts of empty cells where this session's edits live. Route this
      // through the normal window patcher so the previous chunk is evicted:
      // otherwise a whole-column fill leaves every visited 20k-row strip
      // resident in Univer and can grow the renderer past 2 GiB.
      notifyCfStreamWindow(sheetId, range.startRow, range.endRow)
      patchWorksheetRange(
        worksheet,
        ownsAllCells(state) ? undefined : loaded,
        range,
        [],
        state.file.styles,
        [],
        sheetMeta.tables,
        sheetMeta.pivotTables,
        sheetMeta.freeze,
        state.formulaMode,
        state.editJournal,
        state.closure.pinned.get(sheetId),
        state.recalc.overlay.get(sheetId),
        undefined,
        undefined,
        undefined,
        hiddenRowsInfo(state, sheetId),
      )
      if (!ownsAllCells(state)) state.loadedRanges.set(sheetId, range)
      return
    }
    const availableEndRow =
      mapped.indexedThroughScreen === null
        ? null
        : Math.min(mapped.indexedThroughScreen, range.endRow)
    let patchedRange: IRange | undefined
    if (availableEndRow !== null && availableEndRow >= range.startRow) {
      const availableRange = { ...range, endRow: availableEndRow }
      const alreadyLoaded = state.loadedRanges.get(sheetId)
      if (!alreadyLoaded || !containsRange(alreadyLoaded, availableRange)) {
        // Before the patch, so that rules installed right after it see the window. Only the
        // window scrolled to says it: cells read beside it would take the formats from the view.
        notifyCfStreamWindow(sheetId, availableRange.startRow, availableRange.endRow)
        const previous = ownsAllCells(state) ? undefined : alreadyLoaded
        installCells(worksheet, state, sheetMeta, mapped, availableRange, previous)
        if (!ownsAllCells(state)) state.loadedRanges.set(sheetId, availableRange)
        else noteShownRange(state, sheetId, availableRange)
        patchedRange = availableRange
        // Partial recalc windows follow the user: far outside the anchored
        // window the grid would show raw (possibly poisoned) file cache —
        // re-run the sidecar recalc around the new viewport (r141 reopen).
        const recalc = state.recalc
        const follow = recalc.follow.get(sheetId)
        if (
          !state.formulaMode &&
          state.closure.status === 'unavailable' &&
          !recalc.running &&
          // a pending debounce counts as in flight: re-queuing would RESET
          // the timer and starve the open-time recalc while streaming keeps
          // patching every ~250ms
          recalc.timer === null &&
          Date.now() - recalc.lastRunAt > 3000 &&
          (!follow ||
            (!follow.complete && Math.abs(availableRange.startRow - follow.anchorRow) > 200))
        ) {
          queueFormulaRecalc(runtime, lazyWorkbookRef, setMessage)
        }
      }
    }
    const result = mapped.raw
    installRowsAndMerges(runtime, worksheet, state, mapped)
    // After merges (merged-only rows never auto-fit) and stored heights.
    // Bulk AI reads skip it: the measure is a real canvas text layout over
    // every wrap row × the full sheet width, and only non-final chunks load
    // as bulk — their windows are evicted by the next chunk anyway.
    // The stale-height reset must not hide behind the patch gate: the
    // post-indexing retry that finally carries the sheet's merges usually
    // finds its range already loaded and skips the patch entirely.
    const wrapWindow = patchedRange ?? (result.indexingComplete ? range : undefined)
    if (wrapWindow && !bulk) {
      const qualifyingCells = wrapAutoFitCells(
        mapped.screen.cells,
        state.file.styles,
        mapped.screen.rows,
        sheetMeta.columnWidths,
        sheetMeta.defaultRowHeightFixed,
        resolveDefaultRowHeightPt(state.file, sheetMeta),
        wrapWindow,
        mapped.screen.merges,
      )
      const qualifying = [...qualifyingCells.keys()].sort((a, b) => a - b)
      // Measure each row once per column span: streamed windows re-patch the
      // same rows constantly (indexing growth, evict/reload) and re-measuring
      // an unchanged row still emits row-height mutations. Find-replace
      // re-runs its search on every mutation and re-scrolls to the current
      // match, so an unmemoized measure turns Ctrl+F during streaming into an
      // endless scroll/patch/measure loop — the grid visibly shakes until the
      // stream ends. Heights survive eviction; a reload needs no
      // re-measure. Only a window whose wrap cells sit in columns the row's
      // earlier measures never saw (a horizontal scroll on a wide sheet)
      // measures the row again, keeping the taller result. User edits re-fit
      // through Univer's own auto-height path.
      const coverage = wrapCoverage(state, sheetId)
      const freshRows = patchedRange ? wrapRowsOutsideCoverage(coverage, qualifyingCells) : []
      if (freshRows.length > 0) {
        measureWrapAutoFitRows(worksheet, freshRows)
        coverWrapRows(coverage, freshRows, wrapWindow.startColumn, wrapWindow.endColumn)
      }
      const sheetKey = `file-${state.file.sha256}:${sheetId}`
      if (result.indexingComplete) {
        const qualifyingWithoutMerges = wrapAutoFitRows(
          mapped.screen.cells,
          state.file.styles,
          mapped.screen.rows,
          sheetMeta.columnWidths,
          sheetMeta.defaultRowHeightFixed,
          resolveDefaultRowHeightPt(state.file, sheetMeta),
          wrapWindow,
        )
        const stale = takeContaminatedRows(
          sheetKey,
          qualifyingWithoutMerges,
          qualifying,
          mapped.screen.merges,
        )
        resetStaleWrapAutoHeights(
          runtime,
          `file-${state.file.sha256}`,
          worksheet,
          stale.reset,
          mapped.screen.rows,
          resolveDefaultRowHeightPt(state.file, sheetMeta),
        )
        measureWrapAutoFitRows(worksheet, stale.remeasure, false)
        await remeasureWrapRowsAcrossSheet(
          lazyWorkbookRef,
          worksheet,
          state,
          sheetMeta,
          wrapWindow,
          qualifying,
          requestKey,
        )
      } else if (patchedRange) {
        // Only rows actually measured this pass are contamination candidates —
        // the memoized skip keeps earlier passes' rows tracked from their own
        // measure.
        trackPreIndexMeasuredRows(sheetKey, freshRows)
      }
    }
    await installDecorations(runtime, worksheet, state, sheetId, result)
    if (result.indexingComplete) captureSheetFileState(state, sheetId, result)
    const sheet = sheetMeta
    if (!result.indexingComplete) {
      // Poll until the stream finishes: merged-cell ranges and trailing row
      // properties only become available at the end of the worksheet part.
      const indexedRows = (result.indexedThroughRow ?? -1) + 1
      if (
        isActiveSheet(runtime, sheetId) &&
        (result.indexedThroughRow === null || result.indexedThroughRow < mapped.fileEndRow)
      ) {
        setMessage(
          t('appIndexing', {
            name: sheet?.name ?? sheetId,
            rows: formatNumber(indexedRows, getLang()),
          }),
        )
      }
      const nextStalls =
        waitForRequestedRange && (availableEndRow === null || availableEndRow < range.endRow)
          ? nextIndexWaitStall(waitStalls, lastIndexedRow, result.indexedThroughRow)
          : null
      if (waitForRequestedRange && nextStalls !== null) {
        await new Promise((resolve) => setTimeout(resolve, 250))
        if (lazyWorkbookRef.current === state) {
          state.loadingKeys.delete(sheetId)
          await loadRange(
            runtime,
            lazyWorkbookRef,
            worksheet,
            range,
            setMessage,
            true,
            true,
            nextStalls,
            result.indexedThroughRow,
            bulk,
          )
        }
      } else {
        const timer = setTimeout(() => {
          if (lazyWorkbookRef.current !== state) return
          state.loadingKeys.delete(sheetId)
          void loadRange(runtime, lazyWorkbookRef, worksheet, range, setMessage, true).then(() =>
            loadFrozenStrips(runtime, lazyWorkbookRef, worksheet, sheet, range),
          )
        }, 250)
        state.retryTimers.set(sheetId, timer)
      }
    } else if (!state.flags.preloadComplete && isActiveSheet(runtime, sheetId)) {
      // once the full load has ended, the status line is its own
      setMessage(
        t('appStreamingRows', {
          name: state.file.name,
          rows: sheet ? formatNumber(sheet.rowCount, getLang()) : '?',
        }),
      )
    }
  } catch (error: unknown) {
    if (lazyWorkbookRef.current === state && isActiveSheet(runtime, sheetId)) {
      setMessage(error instanceof Error ? error.message : t('appLoadRangeFailed'))
    }
  } finally {
    if (state.loadingKeys.get(sheetId) === requestKey) {
      state.loadingKeys.delete(sheetId)
    }
    wakeRangeWaits(state)
  }
}

/// Loads an AI-requested range before its cells are read from Univer. Normal
/// viewport loading is intentionally fire-and-retry; AI reads instead wait
/// until the requested rows are indexed so unloaded cells cannot masquerade
/// as empty data.
export async function ensureLazyRangeLoaded(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  worksheet: UniverWorksheet,
  range: IRange,
  setMessage: (message: string) => void,
  bulk = false,
): Promise<boolean> {
  const initialState = lazyWorkbookRef.current
  if (!initialState) return false
  const extent = lazySheetScreenExtent(initialState, worksheet.getSheetId())
  if (
    !extent ||
    range.startRow < 0 ||
    range.startColumn < 0 ||
    range.endRow >= extent.rows ||
    range.endColumn >= extent.columns
  ) {
    return false
  }
  await loadRange(
    runtime,
    lazyWorkbookRef,
    worksheet,
    range,
    setMessage,
    false,
    true,
    0,
    null,
    bulk,
  )
  const state = lazyWorkbookRef.current
  const loaded = state?.loadedRanges.get(worksheet.getSheetId())
  return state === initialState && loaded !== undefined && containsRange(loaded, range)
}

/// readWorkbookRange's protocol cap (MAX_RANGE_CELLS in desktop-api.ts):
/// bigger chunks mean fewer sidecar round-trips and evict/reinstall cycles
/// for bulk ops; 100k keeps a chunk's JSON payload around 5MB.
export const SIDECAR_RANGE_CELL_LIMIT = 100_000

/**
 * Applies a bulk edit (fill / large clear) over a possibly-unloaded range of
 * a streamed workbook in sidecar-request-sized chunks: each chunk is loaded
 * into the grid first — so the edit lands on real cells, goes through the
 * normal undoable commands, and the edit journal records it — then edited.
 * Loading a chunk evicts the previous window, but the already-written chunks
 * live in the journal and re-apply whenever their region streams back in.
 * Fully-preloaded workbooks take a single unchunked pass.
 *
 * `neighborColumns` widens each chunk load to the sheet's full width so
 * written formulas with row-local references (=B2*2 in column A) compute
 * against real neighbor values. Value-only edits (constant fills, clears,
 * text replaces) must pass false: loading only the target columns keeps the
 * chunk count minimal, and a target inside rows/columns inserted this
 * session becomes entirely journal-owned — loaded instantly with no sidecar
 * read, independent of how far background indexing has gotten.
 */
export async function applyRangeInLoadedChunks(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  worksheet: UniverWorksheet,
  bounds: IRange,
  applyChunk: (chunk: IRange) => void,
  setMessage: (message: string) => void,
  options?: { neighborColumns?: boolean },
): Promise<void> {
  const state = lazyWorkbookRef.current
  if (!state) throw new Error('No workbook is open.')
  const sheetId = worksheet.getSheetId()
  // Extents are screen-space: chunk coordinates already sit in the current
  // session's shifted space, so the clamp must too (a file-space clamp would
  // cut off / overshoot the last rows and columns after insert/delete ops).
  const extent = lazySheetScreenExtent(state, sheetId)
  const width = bounds.endColumn - bounds.startColumn + 1
  // Degenerate ultra-wide sheets fall back to the target columns even when
  // neighbors were requested, to keep the chunk count bounded.
  const fullWidth = (options?.neighborColumns ?? true) && extent !== null && extent.columns <= 200
  const loadStartColumn = fullWidth ? 0 : bounds.startColumn
  const loadEndColumn = fullWidth && extent !== null ? extent.columns - 1 : bounds.endColumn
  const loadWidth = Math.max(width, loadEndColumn - loadStartColumn + 1)
  const chunkRows = state.flags.preloadComplete
    ? bounds.endRow - bounds.startRow + 1
    : Math.max(1, Math.floor(SIDECAR_RANGE_CELL_LIMIT / loadWidth))
  const totalRows = bounds.endRow - bounds.startRow + 1
  // The final chunk's window stays resident after the loop (the viewport
  // refetch below early-returns when that window already contains the view),
  // so only non-final chunks may skip the wrap auto-fit measure.
  const lastLoadRow = extent ? Math.min(bounds.endRow, extent.rows - 1) : bounds.endRow
  try {
    for (let startRow = bounds.startRow; startRow <= bounds.endRow; startRow += chunkRows) {
      const chunk: IRange = {
        startRow,
        endRow: Math.min(bounds.endRow, startRow + chunkRows - 1),
        startColumn: bounds.startColumn,
        endColumn: bounds.endColumn,
      }
      if (totalRows > chunkRows && isActiveSheet(runtime, sheetId)) {
        setMessage(
          t('appStreamingRows', {
            name: state.file.name,
            rows: `${formatNumber(startRow - bounds.startRow, getLang())} / ${formatNumber(totalRows, getLang())}`,
          }),
        )
      }
      if (!state.flags.preloadComplete && extent) {
        // Clamp the load to the data extent — rows/columns beyond it have
        // nothing to stream in and ensureLazyRangeLoaded would reject them.
        const load: IRange = {
          startRow: chunk.startRow,
          endRow: Math.min(chunk.endRow, extent.rows - 1),
          startColumn: loadStartColumn,
          endColumn: Math.min(loadEndColumn, extent.columns - 1),
        }
        const inExtent = load.startRow <= load.endRow && load.startColumn <= load.endColumn
        const loaded = state.loadedRanges.get(sheetId)
        if (inExtent && (!loaded || !containsRange(loaded, load))) {
          const ok = await ensureLazyRangeLoaded(
            runtime,
            lazyWorkbookRef,
            worksheet,
            load,
            setMessage,
            load.endRow < lastLoadRow,
          )
          if (!ok) {
            throw new Error(
              'Part of the target range could not be loaded — retry after the workbook finishes indexing.',
            )
          }
        }
      }
      applyChunk(chunk)
    }
  } finally {
    // The chunked loads walked the streaming window strip by strip and left
    // it wherever the last chunk (or the failure) happened to be — the cells
    // the user is looking at were evicted along the way. Refetch the
    // viewport so the grid does not sit blank after a bulk edit. The window
    // record must survive: eviction keys off it, so dropping it would leave
    // the final strip resident and untracked. A mid-loop failure can leave
    // an unmeasured bulk window here — stale wrap heights until it scrolls
    // out, accepted over the leak.
    if (!state.flags.preloadComplete && lazyWorkbookRef.current === state) {
      const active = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()
      if (active?.getSheetId() === sheetId) {
        void loadVisibleRange(runtime, lazyWorkbookRef, active, setMessage)
      }
    }
  }
}

export function recordHyperlinks(
  state: LazyWorkbookState,
  sheetId: string,
  hyperlinks: WorkbookRangeResult['hyperlinks'],
): void {
  // all are read by then, and read again they would be back where cells since moved from
  if (state.flags.preloadComplete || hyperlinks.length === 0) return
  let targets = state.hyperlinkTargets.get(sheetId)
  if (!targets) {
    targets = new Map()
    state.hyperlinkTargets.set(sheetId, targets)
  }
  for (const link of hyperlinks)
    targets.set(`${link.row}:${link.column}`, targetNow(state, sheetId, link.target))
}

/// Records the sheet-wide, complete-only file state (protection, manual page
/// breaks, allow-edit ranges) the first time a sheet finishes indexing.
export function captureSheetFileState(
  state: LazyWorkbookState,
  sheetId: string,
  result: WorkbookRangeResult,
): void {
  if (!state.sheetProtections.has(sheetId)) {
    const { protected: on, hasPassword } = result.sheetProtection ?? {}
    // a password beside protection that is off guards nothing
    state.sheetProtections.set(sheetId, { protected: !!on, hasPassword: !!on && !!hasPassword })
  }
  if (!state.sheetPageBreaks.has(sheetId)) {
    state.sheetPageBreaks.set(sheetId, {
      rowBreaks: [...result.rowBreaks],
      colBreaks: [...result.colBreaks],
    })
  }
  if (!state.sheetFilePageSetups.has(sheetId) && result.pageSetup != null) {
    state.sheetFilePageSetups.set(sheetId, result.pageSetup)
  }
  if (!state.sheetProtectedRanges.has(sheetId)) {
    // File coordinates → this session's screen space; later structural ops
    // remap the stored set incrementally (see the App structural listener).
    state.sheetProtectedRanges.set(
      sheetId,
      mapProtectedRanges(
        result.protectedRanges,
        state.editJournal.structuralOps.get(sheetId) ?? [],
      ),
    )
  }
}
