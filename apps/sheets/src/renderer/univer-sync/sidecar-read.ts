// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { type IRange, CellValueType } from '@univerjs/core'
import type { WorkbookRangeResult, WorkbookFile } from '../../shared/desktop-api'
import { changesStructure, fromNeutralStyle, journalCellContentAt } from '../edit-journal'
import { keyRow, keyColumn, closureFetchRanges, cellKey } from '../formula-closure'
import { t, getLang } from '../i18n/locale'
import { formatNumber } from '../i18n/numbers'
import {
  screenRangeToFileRange,
  mapRangeResultToScreen,
  indexedThroughScreenRow,
} from '../view-transform'
import {
  type LazyWorkbookState,
  lazySheetMeta,
  type UniverRuntime,
  lazyFileSheetId,
} from '../univer-state'
import { SIDECAR_RANGE_CELL_LIMIT } from './range-loading'
import {
  recordRowStyleKeys,
  recordHiddenFileRows,
  sheetRowColStyleKeys,
  hiddenRowsInfo,
} from './row-properties'
import { patchWorksheetRange } from './worksheet-patch'
import { inheritedWrapLookup } from './wrap-autofit'
import { toUniverStyle } from './style-map'

/// On-demand precedent pinning for formulas written onto a streamed
/// workbook: the referenced file-sheet cells are fetched (screen-mapped
/// through journaled structural ops), installed into the engine as cached
/// values, and added to the closure pinned map so viewport eviction
/// re-applies them — the new formula then computes correctly and STAYS
/// correct, exactly like closure-mode formulas. The session cell budget was
/// already checked at propose time (streamedPinBudgetError); returns false
/// when a sidecar read fails so the caller can abort before writing a
/// formula that would evaluate against partial data.
/// One source cell for a direct (grid-bypassing) copy read.
export interface RawCopyCell {
  v: string | number | boolean | null
  t: number | null
  s: Record<string, unknown> | null
  /// model-equivalent formula (a session edit); carried verbatim like grid f
  f: string | null
  /// the FILE's formula text for a value-only install (streamed mode) — the
  /// caller decides whether it can be carried (#1123 budget/pinning)
  fileFormula: string | null
}

/**
 * Streamed unfiltered copy_range source reader: consumes the sidecar's
 * mapped payload plus the journal overlay directly instead of installing
 * every source chunk into the Univer grid and reading it back — the install
 * plus triple facade read dominated bulk-copy time and transient renderer
 * memory. Value/type mapping mirrors patchWorksheetRangeInner ('' stays an
 * empty STRING, rich cells collapse to their full text, numbers/booleans
 * stay bare); a cell's own xf resolves through toUniverStyle exactly like
 * the copy's style-pool handling. Returns null when indexing does not catch
 * up in time — the caller falls back to the grid path.
 */
export async function readCopySourceDirect(
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  sheetId: string,
  bounds: IRange,
  setMessage: (message: string) => void,
): Promise<RawCopyCell[][] | null> {
  const state = lazyWorkbookRef.current
  if (!state) return null
  const sheetMeta = lazySheetMeta(state, sheetId)
  if (!sheetMeta) return null
  const journal = state.editJournal
  const journalCells = journal.cells.get(sheetId)
  // File formula text is file-space; structural edits shift coordinates, so
  // carrying it would offset the wrong references (same refusal as
  // indexedFormulaText — the copy degrades to values, like the grid path).
  const fileFormulasReliable = !changesStructure(journal.structuralOps.get(sheetId))
  const width = bounds.endColumn - bounds.startColumn + 1
  const rows = bounds.endRow - bounds.startRow + 1
  const out: RawCopyCell[][] = Array.from({ length: rows }, () =>
    Array.from({ length: width }, () => ({
      v: null,
      t: null,
      s: null,
      f: null,
      fileFormula: null,
    })),
  )
  const chunkRows = Math.max(1, Math.floor(SIDECAR_RANGE_CELL_LIMIT / width))
  for (let startRow = bounds.startRow; startRow <= bounds.endRow; startRow += chunkRows) {
    if (lazyWorkbookRef.current !== state) return null
    const chunk: IRange = {
      startRow,
      endRow: Math.min(bounds.endRow, startRow + chunkRows - 1),
      startColumn: bounds.startColumn,
      endColumn: bounds.endColumn,
    }
    if (rows > chunkRows) {
      setMessage(
        t('appStreamingRows', {
          name: state.file.name,
          rows: `${formatNumber(startRow - bounds.startRow, getLang())} / ${formatNumber(rows, getLang())}`,
        }),
      )
    }
    // Background indexing may not have reached these rows yet — poll like
    // the precedent pinner; on the deadline the caller falls back.
    const deadline = Date.now() + 120_000
    let mapped: MappedRangeRead | null
    for (;;) {
      try {
        mapped = await readSheetRangeMapped(state, sheetId, chunk, sheetMeta)
      } catch {
        return null
      }
      if (lazyWorkbookRef.current !== state) return null
      if (
        mapped === null ||
        mapped.raw.indexingComplete ||
        (mapped.raw.indexedThroughRow !== null && mapped.raw.indexedThroughRow >= mapped.fileEndRow)
      ) {
        break
      }
      if (Date.now() > deadline) return null
      await new Promise((resolve) => setTimeout(resolve, 400))
    }
    // mapped === null: the chunk is entirely journal-owned (inserted this
    // session) — the journal overlay below is the whole content.
    for (const cell of mapped?.screen.cells ?? []) {
      if (
        cell.row < chunk.startRow ||
        cell.row > chunk.endRow ||
        cell.column < chunk.startColumn ||
        cell.column > chunk.endColumn
      ) {
        continue
      }
      const target = out[cell.row - bounds.startRow]?.[cell.column - bounds.startColumn]
      if (!target) continue
      const style = cell.styleIndex === undefined ? undefined : state.file.styles[cell.styleIndex]
      if (style) target.s = toUniverStyle(style) as unknown as Record<string, unknown>
      if (cell.formula && fileFormulasReliable) target.fileFormula = cell.formula
      const value = cell.value
      if (typeof value === 'string') {
        target.v = value
        target.t = CellValueType.STRING
      } else if (value !== null && value !== undefined) {
        target.v = value
      }
    }
  }
  // The journal overlay wins over file content, exactly like the grid's
  // applyJournalOverlay: session values/formulas replace the record, and a
  // journaled style patches on top of the file style.
  if (journalCells || journal.bulkConstantFills.get(sheetId)?.length) {
    for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
      for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
        const entry = journalCells?.get(`${row}:${column}`)
        const target = out[row - bounds.startRow]?.[column - bounds.startColumn]
        if (!target) continue
        if (entry?.styleReset) target.s = null
        if (entry?.style) {
          target.s = {
            ...(target.s ?? {}),
            ...(fromNeutralStyle(entry.style) as Record<string, unknown>),
          }
        }
        const content = journalCellContentAt(journal, sheetId, row, column)
        if (!content.found) continue
        target.fileFormula = null
        if (content.formula) {
          target.f = content.formula
          target.v = null
          target.t = null
        } else {
          target.f = null
          const value = content.value
          if (typeof value === 'string') {
            target.v = value
            target.t = CellValueType.STRING
          } else {
            target.v = value ?? null
            target.t = null
          }
        }
      }
    }
  }
  return out
}

export async function pinStreamedPrecedents(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  needs: ReadonlyMap<string, ReadonlySet<number>>,
): Promise<boolean> {
  const state = lazyWorkbookRef.current
  if (!state || state.formulaMode) return true
  const workbook = runtime.univerAPI.getActiveWorkbook()
  if (!workbook) return false
  for (const [sheetId, keys] of needs) {
    const worksheet = workbook.getSheetBySheetId(sheetId)
    const sheetMeta = state.file.sheets.find((candidate) => candidate.id === sheetId)
    if (!worksheet || !sheetMeta || keys.size === 0) continue
    let pinned = state.closure.pinned.get(sheetId)
    if (!pinned) {
      pinned = new Map()
      state.closure.pinned.set(sheetId, pinned)
    }
    const missing = new Set<number>()
    for (const key of keys) {
      if (!pinned.has(`${keyRow(key)}:${keyColumn(key)}`)) missing.add(key)
    }
    if (missing.size === 0) continue
    for (const range of closureFetchRanges(missing)) {
      // Background indexing may not have reached these rows yet — pinning a
      // partial read would make the formula present a truncated result as
      // success, the exact failure this pinning exists to prevent. Poll
      // until the sidecar has indexed past the requested rows; fail closed
      // on the deadline (the caller aborts before writing the formula).
      const deadline = Date.now() + 60_000
      let mapped: MappedRangeRead | null
      for (;;) {
        try {
          mapped = await readSheetRangeMapped(state, sheetId, range, sheetMeta)
        } catch {
          return false
        }
        if (lazyWorkbookRef.current !== state) return false
        if (
          mapped === null ||
          mapped.raw.indexingComplete ||
          (mapped.raw.indexedThroughRow !== null &&
            mapped.raw.indexedThroughRow >= mapped.fileEndRow)
        ) {
          break
        }
        if (Date.now() > deadline) return false
        await new Promise((resolve) => setTimeout(resolve, 400))
      }
      // Entirely journal-owned region (inserted this session): the grid
      // already holds its cells — nothing streams in, nothing to pin.
      if (!mapped) continue
      recordRowStyleKeys(state, sheetId, mapped.screen.rows)
      recordHiddenFileRows(state, sheetId, mapped.screen.rows, range)
      // Cached values only (useFormulas=false), like every streamed install:
      // a precedent formula cell keeps its Excel-cached value — making it
      // live would require pinning ITS precedents transitively.
      patchWorksheetRange(
        worksheet,
        undefined,
        range,
        mapped.screen.cells,
        state.file.styles,
        mapped.screen.hyperlinks,
        sheetMeta.tables,
        sheetMeta.pivotTables,
        sheetMeta.freeze,
        false,
        state.editJournal,
        pinned,
        state.recalc.overlay.get(sheetId),
        undefined,
        sheetRowColStyleKeys(state, sheetId),
        inheritedWrapLookup(state.file.styles, mapped.screen.rows, sheetMeta.columnWidths),
        hiddenRowsInfo(state, sheetId),
      )
      for (const cell of mapped.screen.cells) {
        const key = cellKey(cell.row, cell.column)
        if (!missing.has(key)) continue
        pinned.set(`${cell.row}:${cell.column}`, { v: cell.value ?? null })
      }
    }
  }
  return true
}

export interface MappedRangeRead {
  /// Result arrays translated into screen coordinates.
  readonly screen: Pick<WorkbookRangeResult, 'cells' | 'rows' | 'merges' | 'hyperlinks'>
  readonly raw: WorkbookRangeResult
  readonly indexedThroughScreen: number | null
  /// File-space end row actually requested; the indexing poll compares the
  /// raw cutoff against this.
  readonly fileEndRow: number
}

/// Per-request cell budget for sidecar range reads; row batches are sized to
/// stay under it (just below MAX_RANGE_CELLS in shared/desktop-api.ts).
const SIDECAR_READ_BATCH_CELLS = 90_000

/// A crashed sidecar is replaced with a process that has never heard of the
/// session ids the renderer is holding, so every read from then on fails and
/// the grid can never load data again. Recovery is driven by the main
/// process's explicit crash notification (see onSidecarCrashed), NOT by an
/// error message: sheets-main and the Rust sidecar both reject an unknown
/// session with the identical "Unknown workbook session." text that the Save
/// swap and closeWorkbook produce on purpose, so a message match fires on
/// ordinary saves.
let sidecarCrashNotified = false

/// Called when the main process reports the sidecar process died. Every
/// session id this renderer holds is now unknown to the replacement process,
/// so the next read re-opens the workbook and adopts a live one.
export function noteSidecarCrash(): void {
  sidecarCrashNotified = true
}

/// One recovery at a time: a crash fails every in-flight read at once, and
/// each would otherwise re-open the file separately.
let sessionRecoveryInFlight: Promise<boolean> | null = null
/// Workbooks already given one automatic recovery. A second loss in the same
/// open workbook is a real failure, not the same crash seen twice — re-opening
/// in a loop would leave the user with a pile of dead sessions.
const sessionRecoveryAttempted = new WeakSet<object>()

/// Re-opens the workbook to get a live sidecar session and adopts its id, so
/// reads resume instead of failing forever against a process that has never
/// seen our session. Unsaved edits are untouched: they live in the edit
/// journal, which is keyed by sheet rather than by session. Only the streaming
/// memos are dropped — the new session streams the file from scratch, and
/// leaving them would claim the windows are already loaded and keep the grid
/// blank.
export async function recoverSidecarSession(state: LazyWorkbookState): Promise<boolean> {
  // The signal is consumed by the read that acts on it, so a crash noticed
  // while no read is in flight still recovers on the next one.
  sidecarCrashNotified = false
  if (sessionRecoveryInFlight) return sessionRecoveryInFlight
  if (sessionRecoveryAttempted.has(state)) return false
  sessionRecoveryAttempted.add(state)
  sessionRecoveryInFlight = (async () => {
    const path = state.file.path
    // Nothing on disk to re-open (a new or imported workbook): leave the
    // status message, only a manual open can recover these.
    if (!path) return false
    // The normal open path, not the merge-source one: a crash re-open is
    // re-opening the workbook itself, so it must adopt the file as a normal
    // session (with the usual csv/xls import handling) rather than opening a
    // second merge input that nothing would ever close.
    const reopened = await window.desktopApi.reopenWorkbook(path)
    if (!reopened) return false
    state.file = { ...state.file, sessionId: reopened.sessionId }
    for (const timer of state.retryTimers.values()) clearTimeout(timer)
    state.retryTimers.clear()
    state.loadedRanges.clear()
    state.loadingKeys.clear()
    state.frozenStripKeys.clear()
    return true
  })()
  try {
    return await sessionRecoveryInFlight
  } catch {
    // A failed re-open is reported by the read that triggered it; do not let
    // the attempt block later ones.
    return false
  } finally {
    sessionRecoveryInFlight = null
  }
}

/// Reads a screen-space range, translating through the sheet's journaled
/// structural operations. Returns null when the range is entirely
/// journal-owned (inserted this session — nothing streams into it). A
/// request spanning deleted file rows — or simply a large one, like the
/// buffered viewport at far zoom-out — can exceed the sidecar's per-read
/// cell budget, so reads are split into row batches.
export async function readSheetRangeMapped(
  state: LazyWorkbookState,
  sheetId: string,
  screenRange: IRange,
  sheet: WorkbookFile['sheets'][number],
): Promise<MappedRangeRead | null> {
  try {
    return await readSheetRangeMappedOnce(state, sheetId, screenRange, sheet)
  } catch (error: unknown) {
    // Every range read in the app funnels through here, so this is the one
    // place a crashed sidecar can be noticed. The gate is the main process's
    // crash notification, NOT the rejection's text: a read that raced the Save
    // swap or a closeWorkbook is rejected with the very same "Unknown workbook
    // session." and is NOT a crash, so it must surface as an ordinary error
    // instead of re-opening the file and orphaning a session.
    if (!sidecarCrashNotified || !(await recoverSidecarSession(state))) throw error
    return await readSheetRangeMappedOnce(state, sheetId, screenRange, sheet)
  }
}

async function readSheetRangeMappedOnce(
  state: LazyWorkbookState,
  sheetId: string,
  screenRange: IRange,
  sheet: WorkbookFile['sheets'][number],
): Promise<MappedRangeRead | null> {
  const ops = state.editJournal.structuralOps.get(sheetId) ?? []
  const fileSheetId = lazyFileSheetId(state, sheetId)
  if (ops.length === 0) {
    const width = screenRange.endColumn - screenRange.startColumn + 1
    const batchRows = Math.max(1, Math.floor(SIDECAR_READ_BATCH_CELLS / width))
    const cells: WorkbookRangeResult['cells'] = []
    const rows: WorkbookRangeResult['rows'] = []
    const merges: WorkbookRangeResult['merges'] = []
    const hyperlinks: WorkbookRangeResult['hyperlinks'] = []
    let raw: WorkbookRangeResult | null = null
    for (
      let startRow = screenRange.startRow;
      startRow <= screenRange.endRow;
      startRow += batchRows
    ) {
      const endRow = Math.min(startRow + batchRows - 1, screenRange.endRow)
      const batch = await window.desktopApi.readWorkbookRange({
        sessionId: state.file.sessionId,
        sheetId: fileSheetId,
        range: { ...screenRange, startRow, endRow },
      })
      cells.push(...batch.cells)
      rows.push(...batch.rows)
      merges.push(...batch.merges)
      hyperlinks.push(...batch.hyperlinks)
      raw = batch
      // Later batches cannot have data before indexing reaches them; the
      // regular retry poll picks the rest up.
      if (batch.indexedThroughRow === null || batch.indexedThroughRow < endRow) break
    }
    if (!raw) {
      // Degenerate empty range (endRow < startRow): let the sidecar answer,
      // preserving the pre-batching behavior for out-of-contract input.
      raw = await window.desktopApi.readWorkbookRange({
        sessionId: state.file.sessionId,
        sheetId: fileSheetId,
        range: screenRange,
      })
    }
    return {
      screen: { ...raw, cells, rows, merges, hyperlinks },
      raw,
      indexedThroughScreen: raw.indexedThroughRow,
      fileEndRow: screenRange.endRow,
    }
  }
  const mappedRange = screenRangeToFileRange(ops, screenRange)
  if (
    !mappedRange ||
    mappedRange.startRow >= sheet.rowCount ||
    mappedRange.startColumn >= sheet.columnCount
  ) {
    return null
  }
  const fileRange: IRange = {
    startRow: mappedRange.startRow,
    endRow: Math.min(mappedRange.endRow, sheet.rowCount - 1),
    startColumn: mappedRange.startColumn,
    endColumn: Math.min(mappedRange.endColumn, sheet.columnCount - 1),
  }
  const width = fileRange.endColumn - fileRange.startColumn + 1
  const batchRows = Math.max(1, Math.floor(SIDECAR_READ_BATCH_CELLS / width))
  const cells: WorkbookRangeResult['cells'] = []
  const rows: WorkbookRangeResult['rows'] = []
  const merges: WorkbookRangeResult['merges'] = []
  const hyperlinks: WorkbookRangeResult['hyperlinks'] = []
  let raw: WorkbookRangeResult | null = null
  for (let startRow = fileRange.startRow; startRow <= fileRange.endRow; startRow += batchRows) {
    const endRow = Math.min(startRow + batchRows - 1, fileRange.endRow)
    const batch = await window.desktopApi.readWorkbookRange({
      sessionId: state.file.sessionId,
      sheetId: fileSheetId,
      range: { ...fileRange, startRow, endRow },
    })
    cells.push(...batch.cells)
    rows.push(...batch.rows)
    merges.push(...batch.merges)
    hyperlinks.push(...batch.hyperlinks)
    raw = batch
    // Later batches cannot have data before indexing reaches them; the
    // regular retry poll picks the rest up.
    if (batch.indexedThroughRow === null || batch.indexedThroughRow < endRow) break
  }
  if (!raw) return null
  return {
    screen: mapRangeResultToScreen(ops, { ...raw, cells, rows, merges, hyperlinks }),
    raw,
    indexedThroughScreen: indexedThroughScreenRow(ops, raw.indexedThroughRow),
    fileEndRow: fileRange.endRow,
  }
}
