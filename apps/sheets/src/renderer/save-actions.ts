// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The save capture: serializes the edit journal and Univer-owned states
 * (filters, CF, DV, notes, defined names) into one saveWorkbookEdits call,
 * with the two-phase split when structural changes entangle additions.
 * The shell asks for it (EditorHandle.save); the bridge applies the request
 * to the original archive, so the live workbook and its journal never change.
 */
import { FormulaDataModel } from '@univerjs/engine-formula'
import { formatAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { areasOverlap } from '@gladoffice/xlsx-gateway/domain/pivot-layout'
import { pivotAxes } from '@gladoffice/xlsx-gateway/glad/pivot-definition'
import { sourceColumns } from '@gladoffice/xlsx-gateway/glad/pivot-fields'
import { isLineMove } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { sheetProtectionWrite } from '@gladoffice/xlsx-gateway/glad/sheet-protection-wish'
import type { WorkbookFilterState } from '../shared/desktop-api'
import {
  isSheetRemoved,
  recordVisualEdit,
  toSaveChartEdits,
  toSaveBulkConstantFills,
  toSaveEdits,
  toSaveHyperlinkEdits,
  toSavePageSetupStates,
  toSavePivotAdds,
  toSaveSheetOps,
  toSaveSparklineAdds,
  toSaveStructuralOps,
  toSaveTableAdds,
  toSaveVisualAdds,
  toSaveVisualEdits,
} from './edit-journal'
import { brokenArrayValues } from './fixed-arrays'
import { fileFormulaAt } from './file-cells'
import { cellAreas, isArrayResult, isHeld as held } from './held-cells'
import { t } from './i18n/locale'
import { deletedAsErrors, toSaveTableGrowth } from './table-references'
import { showToast } from '@gladoffice/ui/toast-bus'
import {
  collectCfStates,
  collectDefinedNamesState,
  collectDvStates,
  collectFilterStates,
  collectNoteStates,
  dvListLosses,
  editedThreads,
} from './univer-sync'
import type { LazyWorkbookState, UniverRuntime } from './univer-state'
import { pivotLabel } from './workbook-ops'
import { loadedWorkbookVisuals } from './visuals-loader'

/** The App refs/state the save flow needs; built fresh per call. */
export interface SaveContext {
  univerRef: { readonly current: UniverRuntime | null }
  lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  setMessage: (message: string) => void
}

/**
 * 'unchanged': nothing to write, the original file is the document.
 * A background capture (the shell's recovery copy) shows no status and no toast.
 */
type SaveResult = 'saved' | 'unchanged' | 'failed'

/** Tells whether a formula fills more cells than its own, which a file has to say for Excel. */
function spillFinder(runtime: UniverRuntime | null) {
  const book = runtime?.univerAPI.getActiveWorkbook()?.getId() ?? ''
  const filled = runtime?.univer.__getInjector().get(FormulaDataModel).getArrayFormulaRange()[book]
  return ({ sheetId, row, column }: { sheetId: string; row: number; column: number }) => {
    const area = filled?.[sheetId]?.[row]?.[column]
    return !!area && (area.startRow < area.endRow || area.startColumn < area.endColumn)
  }
}

/** The threads a save of this workbook was said to turn into notes: said again only for more. */
const saidThreads = new WeakMap<LazyWorkbookState, number>()

/** What a save of this workbook last said its dropdown lists lose: said again only when it changes. */
const saidLists = new WeakMap<LazyWorkbookState, string>()

/** The journal, with the pictures that keep their size moved to end where they do over lines
 *  hidden, shown or resized since. */
function withKeptSizes(runtime: UniverRuntime | null, { file, editJournal }: LazyWorkbookState) {
  const journal = { ...editJournal, visualEdits: new Map(editJournal.visualEdits) }
  const keptAnchor = loadedWorkbookVisuals()?.keptAnchor
  for (const visual of keptAnchor ? file.visuals : []) {
    const { id, sheetId } = visual
    if (!journal.structuralOps.has(sheetId) && !journal.filterDirty.has(sheetId)) continue
    const sheet = runtime?.univerAPI.getActiveWorkbook()?.getSheetBySheetId(sheetId)
    // a size the file states itself needs no marker
    if (!sheet || !visual.anchor.explicitTo) continue
    const anchor = keptAnchor!(
      sheet,
      journal.visualEdits.get(id)?.anchor ?? visual.anchor,
      journal.filterDirty.has(sheetId) ? undefined : journal.structuralOps.get(sheetId),
    )
    if (anchor) recordVisualEdit(journal, visual, { anchor })
  }
  return journal
}

export async function handleSave(
  ctx: SaveContext,
  background = false,
  /** why it failed, for the shell (a refused recovery copy's notice) */
  reason?: (message: string) => void,
): Promise<SaveResult> {
  const state = ctx.lazyWorkbookRef.current
  if (!state) return 'unchanged'
  const fail = (message: string): SaveResult => {
    reason?.(message)
    if (!background) {
      ctx.setMessage(message)
      showToast(message, 'error')
    }
    return 'failed'
  }
  const spills = spillFinder(ctx.univerRef.current)
  const edits = toSaveEdits(state.editJournal).flatMap((edit) => {
    const { formula, ...rest } = edit
    if (!formula) return [edit]
    if (formula !== fileFormulaAt(state, edit.sheetId, edit.row, edit.column))
      return [spills(edit) ? { ...edit, spills: true } : edit]
    // brought back by an undo: the file's own, with all the file has around it
    return edit.style || edit.styleReset ? [{ ...rest, writeValue: false }] : []
  })
  const runtime = ctx.univerRef.current
  const arrays = state.arrayFormulas
  const asWritten = runtime ? deletedAsErrors(runtime, state) : (formula: string) => formula
  for (const edit of edits) if (edit.formula) edit.formula = asWritten(edit.formula)
  if (runtime) edits.push(...brokenArrayValues(runtime, state))
  const bulkConstantFills = toSaveBulkConstantFills(state.editJournal)
  const structuralOps = toSaveStructuralOps(state.editJournal)
  const chartEdits = toSaveChartEdits(state.editJournal)
  const visualEdits = toSaveVisualEdits(withKeptSizes(ctx.univerRef.current, state))
  const visualAdditions = toSaveVisualAdds(state.editJournal)
  const tableGrowth = toSaveTableGrowth(runtime!, state)
  const tableAdditions = toSaveTableAdds(state.editJournal)
  const pivotAdditions = toSavePivotAdds(state.editJournal).map((pivot) => {
    const sheet = runtime!.univerAPI.getActiveWorkbook()!.getSheetBySheetId(pivot.sourceSheetId)!
    const { startRow, endRow, startColumn, endColumn } = pivot.sourceArea
    const header = sheet.getRange(startRow, startColumn, 1, endColumn - startColumn + 1)
    const columns = sourceColumns(pivot.fieldNames, header.getValues()[0]!)
    const labels: Record<string, string> = {}
    for (const { fields, items } of Object.values(pivotAxes(pivot))) {
      for (const [level, field] of fields.entries()) {
        const members = new Set(items[level])
        const offset = columns[field]
        if (offset === null || offset === undefined) continue
        const col = startColumn + offset
        const range = sheet.getRange(startRow + 1, col, endRow - startRow, 1)
        const patterns = range.getNumberFormats()
        range.getRawValues().forEach(([value], i) => {
          const label = pivotLabel(value, patterns[i]![0]!, state.file.date1904 === true)
          if (label !== undefined && !members.has(String(value)))
            labels[formatAddress(startRow + 1 + i, col)] = label
        })
      }
    }
    return { ...pivot, labels, sourceColumns: columns }
  })
  const sparklineAdditions = toSaveSparklineAdds(state.editJournal)
  const sheetOps = toSaveSheetOps(state.editJournal)
  const hyperlinkEdits = toSaveHyperlinkEdits(state.editJournal)
  let filterStates: WorkbookFilterState[]
  try {
    filterStates = collectFilterStates(ctx.univerRef.current, state)
  } catch (error: unknown) {
    return fail(error instanceof Error ? error.message : t('appFilterSnapshotFailed'))
  }
  const unsaveable: string[] = []
  const cfStates = collectCfStates(ctx.univerRef.current, state, (place) => unsaveable.push(place))
  const dvStates = collectDvStates(ctx.univerRef.current, state)
  const sheetProtections = [...state.editJournal.sheetProtection]
    .filter(([sheetId]) => !isSheetRemoved(state.editJournal, sheetId))
    .map(([sheetId, wish]) => ({ sheetId, ...sheetProtectionWrite(wish) }))
  const pageSetupStates = toSavePageSetupStates(state.editJournal)
  const noteStates = collectNoteStates(ctx.univerRef.current, state)
  const pivotCacheRefreshPaths = [...state.editJournal.pivotCacheRefresh]
  // Output-area expansion after layout growth (location ref write-back); the
  // count folds into cacheRefresh.
  const pivotRefreshUpdates = [...state.editJournal.pivotRefreshUpdates].map(([path, update]) => ({
    path,
    cachePath: update.cachePath,
    sheetId: update.sheetId,
    newOutputRef: update.newOutputRef,
    ...(update.layout === undefined ? {} : { layout: update.layout }),
    ...(update.relayout === undefined ? {} : { relayout: update.relayout }),
  }))
  const definedNamesState = collectDefinedNamesState(ctx.univerRef.current, state)
  for (const name of definedNamesState?.names ?? []) name.formula = asWritten(name.formula)
  const workbookProtectionState =
    state.editJournal.workbookProtection.desired === null
      ? null
      : { lockStructure: state.editJournal.workbookProtection.desired }
  const protectedRangeStates = [...state.editJournal.protectedRangesDirty]
    .filter((sheetId) => !isSheetRemoved(state.editJournal, sheetId))
    .map((sheetId) => ({
      sheetId,
      ranges: (state.sheetProtectedRanges.get(sheetId) ?? []).map(({ name, sqref }) => ({
        name,
        sqref,
      })),
    }))
  const themeState =
    state.editJournal.theme.colors === undefined && state.editJournal.theme.fonts === undefined
      ? null
      : {
          ...(state.editJournal.theme.colors === undefined
            ? {}
            : { colors: state.editJournal.theme.colors }),
          ...(state.editJournal.theme.fonts === undefined
            ? {}
            : { fonts: state.editJournal.theme.fonts }),
        }
  // The gateway fails closed when these additions ride with structural or
  // sheet changes (their coordinates entangle). Instead of bouncing the
  // user, hold them back and save in two sequential phases: structure
  // first, then the additions against the first phase's output. A new sheet
  // gets its file id in the first phase, at its place in the saved tab order.
  const hasShifts = structuralOps.length > 0 || sheetOps.length > 0
  const heldPivots = hasShifts ? pivotAdditions : []
  const heldTables = structuralOps.some(isLineMove) ? tableAdditions : []
  // before its table is there a filter would become the sheet's own
  const isHeld = ({ sheetId, filter }: WorkbookFilterState) =>
    heldTables.some((to) => to.sheetId === sheetId && filter && areasOverlap(to.area, filter.range))
  const heldNames = hasShifts ? definedNamesState : null
  const splitSave = heldPivots.length > 0 || heldTables.length > 0 || heldNames !== null
  const added = state.editJournal.sheets.added
  if (heldPivots.some((pivot) => added.has(pivot.sheetId) || added.has(pivot.sourceSheetId)))
    return fail(t('appSaveHeldStranded'))
  const total =
    edits.length +
    bulkConstantFills.length +
    structuralOps.length +
    chartEdits.length +
    sheetOps.length +
    filterStates.length +
    hyperlinkEdits.length +
    cfStates.length +
    dvStates.length +
    pageSetupStates.length +
    noteStates.length +
    pivotCacheRefreshPaths.length +
    sheetProtections.length +
    (definedNamesState === null ? 0 : 1) +
    (workbookProtectionState === null ? 0 : 1) +
    (themeState === null ? 0 : 1) +
    protectedRangeStates.length +
    visualAdditions.length +
    visualEdits.length +
    tableGrowth.length +
    tableAdditions.length +
    pivotAdditions.length +
    sparklineAdditions.length
  // Every save serializes the whole journal against the original archive, so an
  // empty one (nothing edited, or everything undone) means the original file.
  if (total === 0) return 'unchanged'
  // Sheet ops rebuild workbook.xml's tab list, so the save needs the final
  // on-screen order.
  const sheetOrder =
    sheetOps.length === 0
      ? []
      : (ctx.univerRef.current?.univerAPI
          .getActiveWorkbook()
          ?.getSheets()
          .map((sheet) => sheet.getSheetId()) ?? [])
  if (sheetOps.length > 0 && sheetOrder.length === 0) return fail(t('appSheetOrderReadFailed'))
  if (!background) ctx.setMessage(t('appSavingEdits', { count: total }))
  try {
    const { file } = await window.desktopApi.saveWorkbookEdits({
      sessionId: state.file.sessionId,
      mode: 'save',
      // the second phase needs the first phase's output as a session of its own
      ...(splitSave ? { reopen: true } : {}),
      edits,
      heldCells: cellAreas(
        runtime,
        state,
        (cell, ...at) =>
          !isArrayResult(cell) &&
          (held(cell) || !!(cell?.f && arrays.size && fileFormulaAt(state, ...at, arrays))),
      ),
      bulkConstantFills,
      structuralOps,
      chartEdits,
      visualEdits,
      // a PivotChart needs its PivotTable in the same save
      visualAdditions: heldPivots.length > 0 ? [] : visualAdditions,
      tableGrowth,
      tableAdditions: splitSave && heldTables.length > 0 ? [] : tableAdditions,
      pivotAdditions: splitSave && heldPivots.length > 0 ? [] : pivotAdditions,
      sheetOps,
      sheetOrder,
      filterStates: filterStates.filter((one) => !isHeld(one)),
      hyperlinkEdits,
      cfStates,
      dvStates,
      pageSetupStates,
      noteStates,
      pivotCacheRefreshPaths,
      pivotRefreshUpdates,
      sheetProtections,
      sparklineAdditions,
      definedNamesState: splitSave ? null : definedNamesState,
      themeState,
      workbookProtectionState,
      protectedRangeStates,
    })
    if (splitSave) {
      if (!file) throw new Error(t('appSaveFailed'))
      const inFile = <T extends { sheetId: string }>(entry: T) =>
        sheetOrder.length
          ? { ...entry, sheetId: file.sheets[sheetOrder.indexOf(entry.sheetId)]!.id }
          : entry
      // A header typed in this save names its column only where the save has both.
      const headers = heldTables.map(({ sheetId, area }) => ({
        ...area,
        sheetId,
        row: area.startRow,
      }))
      await window.desktopApi.saveWorkbookEdits({
        sessionId: file.sessionId,
        mode: 'save',
        edits: edits.flatMap((edit) => {
          const { sheetId, row, column } = edit
          const header = headers.some(
            (at) =>
              at.sheetId === sheetId &&
              at.row === row &&
              at.startColumn <= column &&
              column <= at.endColumn,
          )
          return header ? [inFile(edit)] : []
        }),
        bulkConstantFills: headers.flatMap((at) =>
          bulkConstantFills.flatMap((fill) => {
            const startColumn = Math.max(fill.startColumn, at.startColumn)
            const endColumn = Math.min(fill.endColumn, at.endColumn)
            const reaches = fill.startRow <= at.row && at.row <= fill.endRow
            return fill.sheetId === at.sheetId && reaches && startColumn <= endColumn
              ? [{ ...inFile(fill), startRow: at.row, endRow: at.row, startColumn, endColumn }]
              : []
          }),
        ),
        structuralOps: [],
        chartEdits: [],
        visualEdits: [],
        visualAdditions: heldPivots.length > 0 ? visualAdditions.map(inFile) : [],
        tableAdditions: heldTables.map(inFile),
        pivotAdditions: heldPivots,
        sheetOps: [],
        sheetOrder: [],
        filterStates: filterStates.filter(isHeld).map(inFile),
        hyperlinkEdits: [],
        cfStates: [],
        dvStates: [],
        pageSetupStates: [],
        noteStates: [],
        pivotCacheRefreshPaths: [],
        pivotRefreshUpdates: [],
        sheetProtections: [],
        sparklineAdditions: [],
        definedNamesState: heldNames,
        themeState: null,
        workbookProtectionState: null,
        protectedRangeStates: [],
      })
    }
    if (ctx.lazyWorkbookRef.current !== state) return 'failed'
    // The shell writes the file next and reports it (gladoffice-save-complete).
    if (!background) {
      ctx.setMessage('')
      const lists = dvListLosses(ctx.univerRef.current, dvStates).join(' ')
      if (lists && lists !== saidLists.get(state)) showToast(lists, 'info')
      saidLists.set(state, lists)
      const threads = editedThreads(state.file, noteStates)
      if (threads > (saidThreads.get(state) ?? 0))
        showToast(t('appThreadsBecameNotes', { count: threads }), 'info')
      saidThreads.set(state, threads)
      if (unsaveable.length > 0)
        showToast(`${unsaveable.join(', ')}: ${t('appCfRuleUnsaveable')}`, 'info')
    }
    return 'saved'
  } catch (error: unknown) {
    if (ctx.lazyWorkbookRef.current !== state) return 'failed'
    const message = error instanceof Error ? error.message : ''
    return fail(localizeSaveError(message) ?? (message || t('appSaveFailed')))
  }
}

/// Gateway save errors users can trigger through normal editing, keyed by a
/// stable substring; unmatched messages surface verbatim (English) as before.
const SAVE_ERROR_PATTERNS = [
  ['cannot shift here', 'appStructuralShiftBlocked'],
  ['A new pivot cannot be saved together with sheet management', 'appSaveErrPivotWithSheetOps'],
  ['A new pivot cannot be saved together with row/column', 'appSaveErrPivotWithRowCol'],
  ['reads its source data from', 'appSaveErrPivotSourceShift'],
  ['A new table cannot be saved together with row/column', 'appSaveErrTableWithRowCol'],
  ['Defined-name edits cannot be saved together', 'appSaveErrNamesWithStructural'],
  // Only the mid-save race from the gateway: the pre-save disk-changed error
  // arrives from the main process already localized (and advises Save As,
  // which stays usable), so it must pass through untouched.
  ['The workbook changed on disk while saving', 'appSaveErrChangedOnDisk'],
  ['The save target is locked by another program', 'appSaveErrTargetLocked'],
  ['style edits cannot be saved', 'appSaveErrStylesheetLimited'],
  ['Saving would change the workbook package structure', 'appSaveErrPackageGuard'],
  ['is a chart sheet; its cells cannot be edited', 'appChartSheetNoEdit'],
  ['charts support', 'appSaveErrChartUnsupported'],
  ['Converting a', 'appSaveErrChartUnsupported'],
  ['Replacing series on a', 'appSaveErrChartUnsupported'],
  ['overlaps the moved rows', 'appSaveErrMoveOverlap'],
  ['Moving the header row of table', 'appSaveErrMoveOverlap'],
  ['Moving the totals row of table', 'appSaveErrMoveOverlap'],
] as const

export function localizeSaveError(message: string): string | null {
  // the gateway's refusal names the tab (Codex review 15)
  const macro = /^"(.*)" is a dialog or macro sheet; its cells cannot be edited/.exec(message)
  if (macro) return t('appMacroSheetNoEdit', { sheet: macro[1]! })
  const hit = SAVE_ERROR_PATTERNS.find(([pattern]) => message.includes(pattern))
  return hit ? t(hit[1]) : null
}
