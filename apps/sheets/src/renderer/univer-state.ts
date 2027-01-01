// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Shared Univer runtime types and lazy-workbook streaming state.
 *
 * Used by both the App component (App.tsx) and the module-level sync
 * helpers (univer-sync.ts).
 */
import {
  BorderStyleTypes,
  BorderType,
  LocalUndoRedoService,
  Worksheet,
  type IRange,
} from '@univerjs/core'
import { SheetInterceptorService } from '@univerjs/sheets'

import type {
  WorkbookFile,
  WorkbookPagePrintSettings,
  WorkbookPivotDefinition,
} from '../shared/desktop-api'
import { FILTER_MUTATIONS } from './app-constants'
import type { createUniver } from './create-univer'
import type { EditJournal } from './edit-journal'
import type { FileFormat } from './format-rules'

export type UniverRuntime = ReturnType<typeof createUniver>
export type ActiveWorkbook = NonNullable<
  ReturnType<UniverRuntime['univerAPI']['getActiveWorkbook']>
>
export type UniverWorksheet = NonNullable<ReturnType<ActiveWorkbook['getActiveSheet']>>

/** The sheet and range a command acts on, read when it is chosen (before its code loads). */
export interface SheetTarget {
  sheet: UniverWorksheet | undefined
  range: ReturnType<ActiveWorkbook['getActiveRange']> | undefined
}
export function activeSheetTarget(runtime: UniverRuntime | null | undefined): SheetTarget {
  const workbook = runtime?.univerAPI.getActiveWorkbook()
  return { sheet: workbook?.getActiveSheet(), range: workbook?.getActiveRange() }
}

/// Column intervals (inclusive) of one row whose cells fed a wrap measure.
export type WrapMeasureCoverage = Array<readonly [number, number]>

export interface LazyWorkbookState {
  /// Mutable only in its `sessionId`: a sidecar crash drops the session
  /// server-side, and recovery re-opens the file to adopt a live one
  /// (see recoverSidecarSession in univer-sync.ts). Every read site reads
  /// `state.file.sessionId` at call time, so swapping it here re-points the
  /// whole workbook at the new session without threading a second id through.
  file: WorkbookFile
  readonly generation: number
  readonly loadedRanges: Map<string, IRange>
  readonly loadingKeys: Map<string, string>
  readonly retryTimers: Map<string, ReturnType<typeof setTimeout>>
  readonly appliedMerges: Map<string, Set<string>>
  readonly appliedRowKeys: Map<string, Set<string>>
  /// Per-sheet, per-row column intervals already run through the load-time
  /// wrap auto-fit measure. Streamed windows re-patch constantly (indexing
  /// growth, evict/reload) and a re-measure of an unchanged row still emits
  /// row-height mutations — find-replace re-searches on every mutation and
  /// re-scrolls to its match, so an unmemoized measure keeps the grid
  /// oscillating for as long as the stream runs. A row is only
  /// measured again when a window brings wrap cells in columns no earlier
  /// measure of that row has seen.
  readonly measuredWrapRows: Map<string, Map<number, WrapMeasureCoverage>>
  /// Per-sheet union of IStyleData keys carried by <row s= customFormat> and
  /// <col style=> defaults. Univer composes row/col styles into every cell
  /// per-property, but an OOXML cell xf is complete: styled cells null these
  /// keys out so nothing bleeds through (Excel semantics).
  readonly rowColStyleKeys: Map<string, Set<string>>
  /// The rules of the file the grid has of each sheet whose formats came in.
  readonly appliedCfSheets: Map<string, FileFormat[]>
  readonly appliedFilterSheets: Set<string>
  readonly appliedDvSheets: Set<string>
  /// Sheets whose last range read predated the sidecar's indexingComplete:
  /// conditional formatting / filters / validations were not yet available,
  /// so an already-loaded range must not satisfy the next load request.
  readonly decorationsPendingSheets: Set<string>
  /// File-side worksheet protection, known once a sheet finishes indexing.
  readonly sheetProtections: Map<string, { protected: boolean; hasPassword: boolean }>
  /// File-side manual page breaks (0-based index of the row/column after the
  /// break, file coordinates), known once a sheet finishes indexing.
  readonly sheetPageBreaks: Map<string, { rowBreaks: number[]; colBreaks: number[] }>
  /// File-side saved print settings (pageSetup / margins / headerFooter),
  /// known once a sheet finishes indexing.
  readonly sheetFilePageSetups: Map<string, WorkbookPagePrintSettings>
  /// File-side allow-edit ranges, known once a sheet finishes indexing.
  readonly sheetProtectedRanges: Map<
    string,
    { name: string; sqref: string; hasPassword: boolean }[]
  >
  /// Defined names the Univer engine rejected at install — preserved verbatim
  /// by the declarative defined-names save.
  readonly uninstalledDefinedNames: Set<WorkbookFile['definedNames'][number]>
  readonly hyperlinkTargets: Map<string, Map<string, string>>
  readonly frozenStripKeys: Map<string, string>
  /// What the filter in each sheet's grid is: the worksheet's own autoFilter or that of `table`
  /// (which lives in the table XML: its choices are edited, the filter itself stays on). The
  /// sheet's others: univer-sync/grid-filters.ts.
  readonly filterOrigins: Map<
    string,
    { origin: 'worksheet' | 'table'; table?: string | undefined; range: IRange }
  >
  /// Data-row span of a filter whose file criteria were restored at install:
  /// the filter model owns row visibility there, so streamed hidden="1" rows
  /// feed its filtered-out cache instead of becoming manual row hides.
  readonly restoredFilterSpans: Map<string, { startRow: number; endRow: number }>
  /// Sheets whose view shows formulas instead of values
  /// (sheetView/@showFormulas): seeded from the file, flipped by the
  /// Formulas-tab toggle, applied
  /// to the global raw-formula render key on sheet activation.
  readonly showFormulaSheets: Set<string>
  /// Small workbooks are fully loaded with formulas handed to Univer's engine
  /// for live recalculation; large ones stream cached values only. A large one
  /// in which nothing computes joins them once it is loaded (preload.ts).
  formulaMode: boolean
  readonly editJournal: EditJournal
  /// preloadRunning: preloadEntireWorkbook is filling the model — viewport
  /// loads must not evict installed rows or shrink loadedRanges meanwhile.
  /// pastGrid: an entered formula reads cells the grid does not have (past-grid.ts); it is
  /// 'loading' until the full load has given it its result, 'none' where that cannot be.
  readonly flags: {
    preloadComplete: boolean
    preloadRunning: boolean
    /// what the full load has read is not how things stand now: it runs once more
    loadAgain?: boolean
    pastGrid?: 'loading' | 'none' | undefined
  }
  /// Closure mode: on streamed workbooks whose formula dependency closure is
  /// small, the closure cells are installed once and pinned (re-applied after
  /// viewport eviction) so the engine recalculates them live.
  readonly closure: {
    status: 'idle' | 'pending' | 'active' | 'unavailable'
    readonly pinned: Map<string, Map<string, PinnedClosureCell>>
  }
  /// Formula text per sheet ('row:col', file coordinates) harvested from
  /// readWorkbookFormulas, so the formula bar can show formulas even when the
  /// closure gave up and the engine never sees them. Display-only.
  readonly formulaText: Map<string, Map<string, string>>
  /** the ranges of those the file has as arrays, by the cell of the formula */
  readonly arrayFormulas: Map<string, Map<string, string>>
  /** of these the ones that keep their area (fixed-arrays.ts) */
  readonly fixedArrays: Map<string, Map<string, string>>
  /// File-cached formula results per sheet ('row:col', screen coordinates),
  /// shown in place of the engine's result when its recalculation errors
  /// (unsupported function, unresolved name). Display-only.
  readonly cachedFormulaValues: Map<string, Map<string, string | number | boolean>>
  /// Parsed pivot definitions keyed by part path, loaded eagerly at open so
  /// pivot refresh stays synchronous.
  readonly pivotDefinitions: Map<string, WorkbookPivotDefinition>
  /// Sheets of the file a save cannot duplicate, by id, with the gateway's reason;
  /// read once the first cells are shown.
  readonly sheetCopyProblems?: Map<string, string>
  /// File-declared hidden rows per sheet, recorded as row properties stream
  /// in — lets the viewport loader budget its window by VISIBLE rows.
  readonly hiddenFileRows: Map<string, Set<number>>
  /// Row-property stream coverage per sheet, contiguous from row 0. Beyond
  /// this row the hidden set is incomplete, so consumers ranking by VISIBLE
  /// order (filtered-table stripes) must fall back to physical parity.
  readonly hiddenRowsCoveredThrough: Map<string, number>
  /// Known row/column outline levels per sheet (file reads + this session's
  /// group edits). Rows outside loaded ranges default to level 0.
  readonly outline: Map<
    string,
    {
      readonly rows: Map<number, { level: number; collapsed: boolean }>
      readonly cols: Map<number, { level: number; collapsed: boolean }>
    }
  >
  /// IronCalc fallback when closure mode is unavailable: file formula-cell
  /// keys per sheet, engine values overlaid on viewport patches, and a
  /// session kill switch after the engine rejects the workbook repeatedly.
  readonly recalc: {
    timer: ReturnType<typeof setTimeout> | null
    generation: number
    /// consecutive engine failures; a success resets it
    failures: number
    /// a sheet's formula list came back truncated (>100k formulas): a cold
    /// IronCalc import of such a workbook grinds for minutes and gigabytes,
    /// so the engine fallback is off for the session — cached values stand
    /// (unless the file has none: see truncatedIndexRetiresEngine)
    engineOverBudget: boolean
    readonly formulaCells: Map<string, ReadonlySet<number>>
    readonly overlay: Map<string, Map<string, PinnedClosureCell>>
    /// per-sheet: viewport row the last SUCCESSFUL overlay window was
    /// anchored at and whether it covered every formula band; a partial
    /// window re-anchors when the user scrolls far from it. Written only
    /// after the sidecar run succeeds — early writes latched stale flags on
    /// failure.
    readonly follow: Map<string, { anchorRow: number; complete: boolean }>
    /// re-anchor throttle: no new run while one is in flight, and at most
    /// one every few seconds — each run reads thousands of sidecar cells
    running: boolean
    lastRunAt: number
  }
}

export interface PinnedClosureCell {
  readonly f?: string
  readonly v?: string | number | boolean | null
  readonly isError?: boolean
}

/// Whether the grid has every cell of the sheet with its formula: a sheet made here, or a fully
/// loaded one.
export const isWholeInGrid = (
  { editJournal, formulaMode, flags }: LazyWorkbookState,
  sheetId: string,
): boolean => editJournal.sheets.added.has(sheetId) || (formulaMode && flags.preloadComplete)

/// Whether the sheet has charts, pictures or shapes, the file's or this session's: its
/// duplicate shows none before it is saved and opened again, then the file's.
export function holdsVisuals(state: LazyWorkbookState, sheetId: string): boolean {
  return [...state.file.visuals, ...state.editJournal.visualAdds].some(
    (visual) => visual.sheetId === sheetId,
  )
}

/// A duplicate's saved part is a clone of its source's (or blank, like its
/// session-added source), so the copy starts from the source's sheet-level
/// file state; decorations Univer already copied must not install again.
/// Entries still unknown on the source stay unknown on the copy.
export function inheritDuplicateFileState(
  state: LazyWorkbookState,
  sheetId: string,
  sourceSheetId: string,
): void {
  const protection = state.sheetProtections.get(sourceSheetId)
  if (protection) state.sheetProtections.set(sheetId, { ...protection })
  const breaks = state.sheetPageBreaks.get(sourceSheetId)
  if (breaks) {
    state.sheetPageBreaks.set(sheetId, {
      rowBreaks: [...breaks.rowBreaks],
      colBreaks: [...breaks.colBreaks],
    })
  }
  const pageSetup = state.sheetFilePageSetups.get(sourceSheetId)
  if (pageSetup) state.sheetFilePageSetups.set(sheetId, pageSetup)
  const ranges = state.sheetProtectedRanges.get(sourceSheetId)
  if (ranges)
    state.sheetProtectedRanges.set(
      sheetId,
      ranges.map((range) => ({ ...range })),
    )
  const filterOrigin = state.filterOrigins.get(sourceSheetId)
  if (filterOrigin) state.filterOrigins.set(sheetId, { ...filterOrigin })
  const filterSpan = state.restoredFilterSpans.get(sourceSheetId)
  if (filterSpan) state.restoredFilterSpans.set(sheetId, { ...filterSpan })
  // as many as the source has by now: those still on their way never reach the copy
  const formats = state.appliedCfSheets.get(sourceSheetId)
  if (formats) state.appliedCfSheets.set(sheetId, [...formats])
  for (const sheets of [
    state.showFormulaSheets,
    state.appliedFilterSheets,
    state.appliedDvSheets,
  ]) {
    if (sheets.has(sourceSheetId)) sheets.add(sheetId)
  }
}

export function lazySheetMeta(
  state: LazyWorkbookState,
  sheetId: string,
): WorkbookFile['sheets'][number] | undefined {
  return state.file.sheets.find((candidate) => candidate.id === sheetId)
}

/// Budget for closure mode: formula cells plus every precedent they read.
export const CLOSURE_MAX_CELLS = 50_000

/// Streaming re-installs viewport cells through the same mutation user edits
/// produce; this flag keeps programmatic patches out of the edit journal AND
/// out of the undo stack (installJournalSuppressionUndoFilter patches the
/// Univer undo service to drop entries while it is active) — otherwise a
/// freshly opened workbook already "has undo", and undoing would strip loaded
/// file content/layout instead of user edits.
/// Shared mutable state between App.tsx and univer-sync.ts.
export const journalSuppression = { active: false }

/// An AI batch whose applied payload exceeds this many cells keeps no undo
/// entry: the stack retains the full mutation matrices both ways (five
/// 200k-cell copies held ~336MB), and entries accumulate across proposals.
/// The apply path surfaces a "too large to undo" notice instead.
export const AI_UNDO_CELL_BUDGET = 100_000

/// Raised around an AI plan apply. Batching merges each command's small item
/// into the stack-top entry, so the budget must be tracked cumulatively over
/// the activation; `dropped` reports the batch entry was discarded.
export const aiBulkUndoGate = {
  active: false,
  dropped: false,
  cells: 0,
  pushed: 0,
  /** the history item its newest part went to */
  item: undefined as unknown,
}

interface UndoRedoItemLike {
  readonly unitID: string
  readonly undoMutations?: readonly { id?: string; params?: unknown }[]
  readonly redoMutations?: readonly { id?: string; params?: unknown }[]
}

/// Bounded: stops counting past `cap` (the budget check needs no exact total).
export function undoPayloadCells(item: UndoRedoItemLike, cap: number): number {
  let cells = 0
  for (const mutation of item.redoMutations ?? []) {
    type Cells = Record<string, object>
    const params = mutation.params as { cellValue?: Cells; to?: { value?: Cells } } | undefined
    const cellValue = params?.cellValue ?? params?.to?.value
    if (!cellValue || typeof cellValue !== 'object') continue
    for (const rowKey in cellValue) {
      const row = cellValue[rowKey]
      if (!row || typeof row !== 'object') continue
      cells += Object.keys(row).length
      if (cells > cap) return cells
    }
  }
  return cells
}

/// The table whose filter a sheet's grid holds: a step's filter mutations name it, as its Undo
/// may run while the grid holds another (univer-sync/grid-filters.ts).
export const filterTable = { of: (_sheetId: string): string | null => null }
export function nameFilter(params: unknown): void {
  const to = params as { subUnitId: string; table?: string | null }
  to.table ??= filterTable.of(to.subUnitId)
}

/// How many steps Undo goes back: STACK_CAPACITY in patches/@univerjs%2Fcore@0.25.1.patch.
export const UNDO_STEPS = 100
/// The newest steps stay whatever they hold, as many as Univer itself keeps.
const ANY_SIZE_STEPS = 20
/// What the steps before those may hold together: 100,000 written cells, each as it was and as it
/// is. A write of 50,000 cells holds about 11 MB, so 100 of them would hold over 1 GB.
const OLDER_STEP_CELLS = 200_000
/// Only the newest step still grows, so an older one is counted once.
const countedSteps = new WeakMap<UndoRedoItemLike, number>()

/// How many of the oldest steps are too much for the memory.
function stepsPastBudget(stack: readonly UndoRedoItemLike[]): number {
  let cells = 0
  for (let at = stack.length - ANY_SIZE_STEPS - 1; at >= 0; at--) {
    const step = stack[at]!
    let size = countedSteps.get(step)
    if (size === undefined) {
      const redoMutations = [...(step.undoMutations ?? []), ...(step.redoMutations ?? [])]
      size = undoPayloadCells({ unitID: step.unitID, redoMutations }, OLDER_STEP_CELLS)
      countedSteps.set(step, size)
    }
    cells += size
    if (cells > OLDER_STEP_CELLS) return at + 1
  }
  return 0
}

let undoFilterInstalled = false

/// Drops undo-stack entries pushed while journalSuppression is active.
/// This must patch LocalUndoRedoService.prototype: the DI injector hands out
/// a lazy redi proxy, so assigning a wrapper onto the resolved instance only
/// shadows the proxy — Univer-internal command handlers resolve the real
/// instance and would keep calling the unwrapped method (which is exactly how
/// file opens used to leak load-time set-range-values entries into undo).
export function installJournalSuppressionUndoFilter(): void {
  if (undoFilterInstalled) return
  undoFilterInstalled = true
  const proto = LocalUndoRedoService.prototype as unknown as {
    pushUndoRedo(item: UndoRedoItemLike): void
  }
  const originalPush = proto.pushUndoRedo
  proto.pushUndoRedo = function (this: unknown, item: UndoRedoItemLike) {
    if (journalSuppression.active) return
    for (const { id, params } of [...(item.undoMutations ?? []), ...(item.redoMutations ?? [])])
      if (FILTER_MUTATIONS.has(id!)) nameFilter(params)
    if (aiBulkUndoGate.active) {
      aiBulkUndoGate.pushed += 1
      if (aiBulkUndoGate.dropped) return
      aiBulkUndoGate.cells += undoPayloadCells(item, AI_UNDO_CELL_BUDGET + 1)
      if (aiBulkUndoGate.cells > AI_UNDO_CELL_BUDGET) {
        aiBulkUndoGate.dropped = true
        // Chunks already merged into the stack-top batch entry must go too —
        // keeping them would make undo revert only part of the operation.
        const service = this as {
          _getUndoStack?: (unitId: string) => unknown[] | undefined
          _getRedoStack?: (unitId: string) => unknown[] | undefined
          _updateStatus?: () => void
        }
        if (aiBulkUndoGate.pushed > 1) {
          const stack = service._getUndoStack?.(item.unitID)
          const at = stack?.lastIndexOf(aiBulkUndoGate.item) ?? -1
          if (at >= 0) stack!.splice(at, 1)
        }
        // The original push clears redo on entry; a batch dropped on its
        // first item must not leave a stale redo replayable over the change.
        const redoStack = service._getRedoStack?.(item.unitID)
        if (Array.isArray(redoStack)) redoStack.length = 0
        service._updateStatus?.()
        return
      }
    }
    originalPush.call(this, item)
    const history = this as {
      _getUndoStack(unitId: string): UndoRedoItemLike[] | null
      _updateStatus(): void
    }
    const stack = history._getUndoStack(item.unitID)
    const past = stack ? stepsPastBudget(stack) : 0
    if (past) {
      stack!.splice(0, past)
      history._updateStatus()
    }
    if (aiBulkUndoGate.active) aiBulkUndoGate.item = stack?.at(-1)
  }
}

/// Excel never re-measures row heights when opening a file: a row shows its
/// stored ht (or the sheet default) and wrapped/tall content is clipped.
/// Univer's AutoHeightController re-measures every auto (ia≠0) row touched by
/// SetRangeValues-style commands, so streaming file content into the grid
/// ballooned wrapped rows. While this flag is up, the auto-height interceptor
/// yields nothing; rows keep ia=1 so later USER edits still auto-fit.
export const loadAutoHeightSuppression = { active: false }

let autoHeightGateInstalled = false

/// Same prototype-patch shape as the undo filter above: command handlers
/// resolve the real service, so wrapping the resolved instance is not enough.
export function installLoadAutoHeightGate(): void {
  if (autoHeightGateInstalled) return
  autoHeightGateInstalled = true
  type AutoHeightMutations = {
    preUndos: unknown[]
    undos: unknown[]
    preRedos: unknown[]
    redos: unknown[]
  }
  const proto = SheetInterceptorService.prototype as unknown as {
    generateMutationsOfAutoHeight(ctx: unknown): AutoHeightMutations
  }
  const original = proto.generateMutationsOfAutoHeight
  proto.generateMutationsOfAutoHeight = function (this: unknown, ctx: unknown) {
    if (loadAutoHeightSuppression.active) {
      return { preUndos: [], undos: [], preRedos: [], redos: [] }
    }
    return original.call(this, ctx)
  }
  // SetRangeValuesCommand measures every written cell's height (a canvas
  // text layout each) BEFORE asking for the auto-height mutations, so the
  // gate above alone still paid the measure on every streamed window.
  const worksheetProto = Worksheet.prototype as unknown as {
    getCellHeight(row: number, col: number): number
  }
  const originalCellHeight = worksheetProto.getCellHeight
  worksheetProto.getCellHeight = function (this: unknown, row: number, col: number) {
    if (loadAutoHeightSuppression.active) return 0
    return originalCellHeight.call(this, row, col)
  }
}

export const BORDER_COMMAND_TYPES: Record<string, BorderType> = {
  all: BorderType.ALL,
  outer: BorderType.OUTSIDE,
  'thick-outer': BorderType.OUTSIDE,
  top: BorderType.TOP,
  bottom: BorderType.BOTTOM,
  left: BorderType.LEFT,
  right: BorderType.RIGHT,
  none: BorderType.NONE,
}

/// ST_BorderStyle names accepted by the Format Cells line-style picker and formatRange.
export const BORDER_LINE_STYLE_TYPES: Record<string, BorderStyleTypes> = {
  thin: BorderStyleTypes.THIN,
  medium: BorderStyleTypes.MEDIUM,
  thick: BorderStyleTypes.THICK,
  double: BorderStyleTypes.DOUBLE,
  hair: BorderStyleTypes.HAIR,
  dashed: BorderStyleTypes.DASHED,
  dotted: BorderStyleTypes.DOTTED,
}

/**
 * The name of `sheetId` when a PivotTable reads its data from it, the file's (definitions
 * load at open, `pivotDefinitions`) or one made since, else null.
 */
export function pivotSourceSheetName(state: LazyWorkbookState, sheetId: string): string | null {
  const { name, tables = [] } = state.file.sheets.find((sheet) => sheet.id === sheetId) ?? {}
  if (name === undefined || state.editJournal.sheets.added.has(sheetId)) return null
  const { pivotAdds, pivotRefreshUpdates, sheets } = state.editJournal
  // an edited one of the file has no definition until the save
  const edited = [...(pivotRefreshUpdates?.values() ?? [])].flatMap(
    ({ relayout }) => relayout ?? [],
  )
  if (
    [...pivotAdds, ...edited].some(
      (add) => add.sourceSheetId === sheetId && !sheets.removed.has(add.sheetId),
    )
  )
    return name
  const tableNames = tables.map((table) => table.name?.toLowerCase())
  for (const [path, { sourceSheet, sourceName }] of state.pivotDefinitions ?? [])
    if (
      !state.editJournal.pivotRemovals.has(path) &&
      (sourceSheet.toLowerCase() === name.toLowerCase() ||
        (sourceName && tableNames.includes(sourceName.toLowerCase())))
    )
      return name
  return null
}
