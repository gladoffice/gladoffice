// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { ICommandService, Rectangle, type IRange } from '@univerjs/core'
import { SetTriggerFormulaCalculationStartMutation } from '@univerjs/engine-formula'
import { areaText } from '@gladoffice/xlsx-gateway/glad/move-references'
import { formatSheetQualifier } from '@gladoffice/xlsx-gateway/glad/sheet-references'
import { mayBeArray } from '@gladoffice/xlsx-gateway/glad/spill-rule'
import type { WorkbookRangeResult } from '../../shared/desktop-api'
import type { WorkbookRecalcResult } from '../../shared/desktop-api/range-schema'
import { changesStructure, isSheetRemoved, journalSize, toRecalcUserInput } from '../edit-journal'
import { cellKey, recalcReadRanges, closureFetchRanges } from '../formula-closure'
import { t } from '../i18n/locale'
import { cellAreas, isHeld } from '../held-cells'
import { nameNow } from '../moved-file-state'
import { pastFormulas, type PastFormula } from '../past-grid'
import {
  type UniverRuntime,
  type LazyWorkbookState,
  type PinnedClosureCell,
  journalSuppression,
  loadAutoHeightSuppression,
} from '../univer-state'
import { recordCachedFormulaValues, applyPinnedOverlay, isActiveSheet } from './worksheet-patch'
import { recalcResultKeepsCache } from './formula-cache'

const RECALC_DEBOUNCE_MS = 600
/// a busy rejection re-queues after the in-flight import has had a chance
/// to move on; rejections are cheap, so a modest cadence is fine
const RECALC_BUSY_RETRY_MS = 5000
const RECALC_READ_BUDGET = 20_000
const RECALC_MAX_EDITS = 10_000
/// transient sidecar hiccups retry on the next edit; repeated rejection of
/// this workbook disables the fallback for the session
export const RECALC_MAX_FAILURES = 3
/// The fallback cold-imports the whole file into IronCalc at ~460 bytes per
/// grid cell of transient RSS (a 31MB / 8.7M-cell pure-data upload burned
/// ~4GB for minutes at open) — and the formula-count gate never fires on
/// such files. Cap by grid cell count (the dominant cost) and by compressed
/// size (catches string-heavy files with small grids): past either, cached
/// values stand for the session, same as engineOverBudget after a truncated
/// formula index. 2M cells ≈ 1GB import.
export const RECALC_MAX_FILE_BYTES = 64 * 1024 * 1024
export const RECALC_MAX_GRID_CELLS = 2_000_000

/// Decided once at open (engineOverBudget seed); the recalc queue re-checks
/// nothing size-related after that.
export function recalcOverBudgetAtOpen(
  fileBytes: number | undefined,
  gridCellCount: number,
): boolean {
  return (fileBytes ?? 0) > RECALC_MAX_FILE_BYTES || gridCellCount > RECALC_MAX_GRID_CELLS
}

/** The workbooks that have told of their held values, with how to do it again. */
const told = new WeakMap<LazyWorkbookState, () => void>()
export const tellAgain = (state: LazyWorkbookState): void => told.get(state)?.()

/** That values are the file's and where the first of them stand, or null without any. For what
 *  computes with the values of a range (`within`), once an edit may have made them old. */
export function heldNotice(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  within?: { readonly sheetId: string; readonly range: IRange },
): string | null {
  if (within && journalSize(state.editJournal) === 0) return null
  const held = cellAreas(runtime, state, isHeld).filter(
    (area) =>
      !within || (area.sheetId === within.sheetId && Rectangle.intersects(area, within.range)),
  )
  const names = held
    .slice(0, 10)
    .map((area) => `${formatSheetQualifier(nameNow(state, area.sheetId))}!${areaText(area)}`)
  if (held.length > 10) names.push('…')
  return held.length > 0 ? `${t('appHeldValues')} (${names.join(', ')})` : null
}

/// IronCalc fallback: when closure mode gave up on a streamed workbook, the
/// pending edits still recalculate — in the sidecar, against the on-disk
/// file — and the formula cells' engine values overlay the viewport.
/// Where the grid computes, it says once for the workbook that it holds values.
export function queueFormulaRecalc(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  setMessage: (message: string) => void,
): void {
  const state = lazyWorkbookRef.current
  // minimal states (tests, partial teardown) may carry no recalc slot
  if (!state?.recalc || told.has(state)) return
  if (!state.formulaMode) {
    const { status } = state.closure
    if (pastFormulas(state).size > 0) {
      if (status !== 'unavailable' && status !== 'active') return
    } else if (status !== 'unavailable' || !engineHasFile(state)) return
  }
  if (state.recalc.timer) clearTimeout(state.recalc.timer)
  state.recalc.timer = setTimeout(() => {
    state.recalc.timer = null
    if (lazyWorkbookRef.current !== state) return
    if (!state.formulaMode)
      return void runFormulaRecalc(runtime, lazyWorkbookRef, state, setMessage)
    told.set(state, () => {
      told.delete(state)
      queueFormulaRecalc(runtime, lazyWorkbookRef, setMessage)
    })
    const notice = heldNotice(runtime, state)
    if (notice) setMessage(notice)
  }, RECALC_DEBOUNCE_MS)
}

/// The engine loads the file from disk; session structural edits would
/// desync every coordinate — fail soft to cached values.
const engineHasFile = ({ recalc, editJournal }: LazyWorkbookState): boolean =>
  recalc.failures < RECALC_MAX_FAILURES &&
  !recalc.engineOverBudget &&
  ![...editJournal.structuralOps.values()].some(changesStructure)

type EngineEdit = { sheetId: string; row: number; column: number; input: string }

/// The session's contents for the engine; null when it cannot represent them.
function engineEdits(state: LazyWorkbookState): EngineEdit[] | null {
  if (!engineHasFile(state)) return null
  const edits: EngineEdit[] = []
  for (const [sheetId, entries] of state.editJournal.cells) {
    if (isSheetRemoved(state.editJournal, sheetId)) continue
    // A sheet added this session has no file part; formulas may reference
    // it, so the file-backed engine cannot represent this workbook.
    if (state.editJournal.sheets.added.has(sheetId)) return null
    for (const entry of entries.values()) {
      if (!entry.hasValue && !entry.formula) continue
      if (edits.length >= RECALC_MAX_EDITS) return null
      const { row, column } = entry
      edits.push({ sheetId, row, column, input: toRecalcUserInput(entry) })
    }
  }
  return edits
}

/// The formulas past the grid (past-grid.ts) that still stand where the engine was asked for them.
export function askedFormulas(state: LazyWorkbookState): PastFormula[] {
  const asked = pastFormulas(state)
  for (const [key, { sheetId, row, column, formula }] of asked) {
    const entry = state.editJournal.cells.get(sheetId)?.get(`${row}:${column}`)
    if (entry?.formula !== formula || isSheetRemoved(state.editJournal, sheetId)) asked.delete(key)
  }
  return [...asked.values()]
}

/// Has Univer calculate these formulas again, and what depends on them.
export function calculateAgain(runtime: UniverRuntime, formulas: readonly PastFormula[]): void {
  if (formulas.length === 0) return
  const unitId = runtime.univerAPI.getActiveWorkbook()!.getId()
  const dirtyRanges = formulas.map(({ sheetId, row, column }) => ({
    unitId,
    sheetId,
    range: { startRow: row, endRow: row, startColumn: column, endColumn: column },
  }))
  const commands = runtime.univer.__getInjector().get(ICommandService)
  // not local: an export waits for what follows it (calc-options.ts, watchEdits)
  commands.syncExecuteCommand(SetTriggerFormulaCalculationStartMutation.id, { dirtyRanges })
}

/// Has Univer take the engine's results of these formulas, none of them without `cells`, and
/// calculate what depends on them. Returns whether each has one.
function answer(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  asked: readonly PastFormula[],
  cells: WorkbookRecalcResult['cells'] = [],
): boolean {
  const at = new Map(cells.map((cell) => [`${cell.sheetId}:${cell.row}:${cell.column}`, cell]))
  const { sheets, definedNames } = state.editJournal
  const changed = asked.filter((of) => {
    const cell = at.get(`${of.sheetId}:${of.row}:${of.column}`)
    const isError = cell?.isError === true
    // names of this session are not in the file, and of several results the grid would show one
    const isUnknown = isError && (sheets.renamed.size > 0 || definedNames.dirty)
    const value =
      !cell || isUnknown || cell.formatted === '#ERROR!' || mayBeArray(of.formula)
        ? null
        : (cell.number ?? cell.formatted)
    if (of.value === value && of.isError === isError) return false
    Object.assign(of, { value, isError })
    return true
  })
  calculateAgain(runtime, changed)
  return asked.every(({ value }) => value !== null)
}

/// A truncated formula index (>100k formulas on one sheet) normally retires
/// the engine for the session: the cold import of that file class grinds for
/// minutes, and the cached values already on screen are Excel's own results.
/// A file whose formula cells carry no cached value at all (a generator that
/// never calculated; Excel recomputes on open via fullCalcOnLoad) shows
/// nothing instead, so there the recalc stays the only source of values.
export function truncatedIndexRetiresEngine(state: {
  readonly cachedFormulaValues: ReadonlyMap<string, ReadonlyMap<string, unknown>>
}): boolean {
  for (const cached of state.cachedFormulaValues.values()) if (cached.size > 0) return true
  return false
}

/// Formula-cell keys for one sheet, fetched once. A truncated list (>100k
/// formulas) caches as empty — unknown coverage would recalc the wrong set;
/// an incomplete index returns null so the next edit retries.
async function recalcFormulaCellKeys(
  state: LazyWorkbookState,
  sheetId: string,
): Promise<ReadonlySet<number> | null> {
  const cached = state.recalc.formulaCells.get(sheetId)
  if (cached) return cached
  const result = await window.desktopApi.readWorkbookFormulas({
    sessionId: state.file.sessionId,
    sheetId,
  })
  if (result.truncated) {
    state.recalc.formulaCells.set(sheetId, new Set())
    recordCachedFormulaValues(state, sheetId, result.cells)
    if (truncatedIndexRetiresEngine(state)) state.recalc.engineOverBudget = true
    return null
  }
  if (!result.indexingComplete) return null
  storeFormulaText(state, sheetId, result.cells)
  // The file's cached results, for the overlay verdict and the display
  // fallback (streamed installs never record them).
  recordCachedFormulaValues(state, sheetId, result.cells)
  const keys = new Set<number>()
  for (const cell of result.cells) keys.add(cellKey(cell.row, cell.column))
  state.recalc.formulaCells.set(sheetId, keys)
  return keys
}

/// Keep the file's formula text around for the formula bar — the closure may
/// still give up, and the recalc overlay only carries values.
export function storeFormulaText(
  state: LazyWorkbookState,
  sheetId: string,
  cells: WorkbookRangeResult['cells'],
): void {
  let bySheet = state.formulaText.get(sheetId)
  if (!bySheet) {
    bySheet = new Map()
    state.formulaText.set(sheetId, bySheet)
  }
  // Viewport harvesting on a million-formula sheet would grow without bound;
  // dropping the store only costs formula-bar text for long-unseen cells.
  if (bySheet.size > 200_000) bySheet.clear()
  for (const cell of cells) {
    if (!cell.formula) continue
    bySheet.set(`${cell.row}:${cell.column}`, cell.formula)
    if (cell.arrayRef) {
      const arrays = state.arrayFormulas.get(sheetId) ?? new Map<string, string>()
      state.arrayFormulas.set(sheetId, arrays.set(`${cell.row}:${cell.column}`, cell.arrayRef))
    }
  }
}

async function runFormulaRecalc(
  runtime: UniverRuntime,
  lazyWorkbookRef: { current: LazyWorkbookState | null },
  state: LazyWorkbookState,
  setMessage: (message: string) => void,
): Promise<void> {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getActiveSheet()
  if (!workbook || !worksheet) return
  const sheetId = worksheet.getSheetId()
  const asked = askedFormulas(state)
  const edits = engineEdits(state)
  if (!edits) {
    if (asked.length === 0) return
    state.recalc.generation += 1
    state.recalc.running = false
    answer(runtime, state, asked)
    return setMessage(t('appFormulaRecordedPartial'))
  }
  // the grid computes the file's own formulas in closure mode, and an added sheet has none
  const isOverlaid =
    state.closure.status === 'unavailable' && !state.editJournal.sheets.added.has(sheetId)
  if (!isOverlaid && asked.length === 0) return
  const generation = ++state.recalc.generation
  state.recalc.running = true
  state.recalc.lastRunAt = Date.now()
  try {
    const keys = isOverlaid ? await recalcFormulaCellKeys(state, sheetId) : null
    if (lazyWorkbookRef.current !== state) return
    const viewportStartRow = state.loadedRanges.get(sheetId)?.startRow ?? 0
    const reads = keys ? recalcReadRanges(keys, viewportStartRow, RECALC_READ_BUDGET) : []
    // nothing to recalculate on this sheet: mark it followed so the
    // finished-run chain below doesn't loop on it forever
    if (keys && reads.length === 0)
      state.recalc.follow.set(sheetId, { anchorRow: viewportStartRow, complete: true })
    if (reads.length === 0 && asked.length === 0) return
    const result = await window.desktopApi.recalcWorkbook({
      sessionId: state.file.sessionId,
      edits,
      reads: [
        ...reads.map((range) => ({ sheetId, range })),
        ...asked.map(({ sheetId, row, column }) => ({
          sheetId,
          range: { startRow: row, endRow: row, startColumn: column, endColumn: column },
        })),
      ],
    })
    // A newer run superseded this one while the sidecar was evaluating.
    if (lazyWorkbookRef.current !== state || state.recalc.generation !== generation) return
    const isWhole = answer(runtime, state, asked, result.cells)
    state.recalc.failures = 0
    if (reads.length === 0) {
      setMessage(
        t(isWhole ? 'appRecalcDone' : 'appFormulaRecordedPartial', { count: asked.length }),
      )
      return
    }
    const windowComplete = reads.length === closureFetchRanges(keys!).length
    const overlay = new Map<string, PinnedClosureCell>()
    let unsupported = 0
    const journalCells = state.editJournal.cells.get(sheetId)
    const formulaTextBySheet = state.formulaText.get(sheetId)
    const cachedBySheet = state.cachedFormulaValues.get(sheetId)
    for (const cell of result.cells) {
      if (cell.sheetId !== sheetId || !cell.isFormula) continue
      // The user's own journaled edits stay authoritative on screen.
      if (journalCells?.has(`${cell.row}:${cell.column}`)) continue
      const key = `${cell.row}:${cell.column}`
      const formulaText = formulaTextBySheet?.get(key)
      if (
        recalcResultKeepsCache(
          cell.formatted,
          formulaText,
          cachedBySheet?.get(key),
          edits.length > 0,
        )
      ) {
        unsupported += 1
        continue
      }
      overlay.set(`${cell.row}:${cell.column}`, {
        v: cell.number ?? cell.formatted,
        ...(cell.isError ? { isError: true } : {}),
      })
    }
    state.recalc.overlay.set(sheetId, overlay)
    state.recalc.follow.set(sheetId, { anchorRow: viewportStartRow, complete: windowComplete })
    const loaded = state.loadedRanges.get(sheetId)
    if (loaded && overlay.size > 0) {
      journalSuppression.active = true
      loadAutoHeightSuppression.active = true
      try {
        applyPinnedOverlay(worksheet, overlay, undefined, loaded)
      } finally {
        journalSuppression.active = false
        loadAutoHeightSuppression.active = false
      }
    }
    if (!isWhole) setMessage(t('appFormulaRecordedPartial'))
    else if (isActiveSheet(runtime, sheetId)) {
      setMessage(
        unsupported > 0
          ? t('appRecalcPartial', { count: unsupported })
          : t('appRecalcDone', { count: overlay.size + asked.length }),
      )
    }
  } catch (error: unknown) {
    // Fail soft: cached values stay on screen and the save still asks Excel
    // to recalculate on open. Repeated failures disable the fallback — but
    // only the current run may count (mirrors the success path's guard):
    // a superseded run failing after a newer success must not stack stale
    // failures toward the kill switch. "Busy" is not a failure — another
    // recalculation holds the worker and this one simply retries later.
    if (lazyWorkbookRef.current !== state || state.recalc.generation !== generation) return
    const busy = error instanceof Error && error.message.includes('busy with another recalculation')
    if (!busy) {
      state.recalc.failures += 1
      if (asked.length > 0) {
        answer(runtime, state, asked)
        setMessage(t('appFormulaRecordedPartial'))
      }
    }
    // The in-flight import that rejected this run may itself be superseded
    // (its success is discarded under the generation guard), so a busy pass
    // must re-queue or the workbook keeps cached values after the edit.
    if (busy && !state.recalc.timer) {
      state.recalc.timer = setTimeout(() => {
        state.recalc.timer = null
        if (lazyWorkbookRef.current !== state) return
        queueFormulaRecalc(runtime, lazyWorkbookRef, setMessage)
      }, RECALC_BUSY_RETRY_MS)
    }
  } finally {
    if (state.recalc.generation === generation) {
      state.recalc.running = false
      // A sheet switched to while this run was in flight got its first-follow
      // queue attempt swallowed by the running/cooldown guards, and nothing
      // rechecks a fully loaded viewport — chain one run for it. STRICTLY a
      // different sheet: chaining on the run's own sheet would turn failures
      // and incomplete indexes into an immediate retry loop that burns the
      // RECALC_MAX_FAILURES budget before any edit.
      try {
        const activeId = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
        if (
          activeId &&
          activeId !== sheetId &&
          lazyWorkbookRef.current === state &&
          state.closure.status === 'unavailable' &&
          state.recalc.failures < RECALC_MAX_FAILURES &&
          !state.recalc.follow.has(activeId)
        ) {
          queueFormulaRecalc(runtime, lazyWorkbookRef, setMessage)
        }
      } catch {
        /* workbook mid-teardown */
      }
    }
  }
}
