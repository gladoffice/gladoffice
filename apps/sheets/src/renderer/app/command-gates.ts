// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { RefObject, Dispatch, SetStateAction } from 'react'
import { linesAreItsOwn } from '../univer-sync/visuals'
import { loadedWorkbookVisuals } from '../visuals-loader'
import { workbookStructureLocked } from '../univer-sync'
import { heldNotice } from '../univer-sync/recalc'
import {
  journalSuppression,
  isWholeInGrid,
  lazySheetMeta,
  type UniverRuntime,
  type LazyWorkbookState,
} from '../univer-state'
import {
  filterAreaFor,
  largeSheetFailure,
  structuralFailure,
  tableOverlapping,
} from '../sheet-gates'
import { bringForCommand, filterModelOf } from '../univer-sync/grid-filters'
import type { PivotActionContext } from '../pivot-actions'
import { deletePivots, pivotsCleared } from '../pivot-delete'
import { lostPivotFields, changesPivotCells, pivotAreas, pivotMoveRefusal } from '../sheet-pivots'
import type { SheetsChrome } from '../../chrome/store.svelte'
import { CanceledError, LocaleService, type IMutationInfo, type IRange } from '@univerjs/core'
import { showToast } from '@gladoffice/ui/toast-bus'
import { IAutoFillService } from '@univerjs/sheets'
import { ISheetClipboardService } from '@univerjs/sheets-ui'
import { holdToExcelLimits } from '../excel-limits'
import { collectCellFormulaTexts, formulaCheck } from '../formula-cost'
import { iconSetSaveable, cfRuleUnsaveableReason } from '@gladoffice/xlsx-gateway/gateway/xlsx-cf'
import {
  AXIS_ATTR_MUTATIONS,
  COPY_SHEET_COMMAND,
  REMOVE_SHEET_COMMAND,
  SHEET_LIFECYCLE_MUTATIONS,
  DV_MUTATIONS,
  MERGE_MUTATIONS,
  MOVE_RANGE_MUTATION,
  ROW_COLUMN_MUTATIONS,
  SET_RANGE_VALUES_COMMAND,
  STRUCTURAL_EDIT_COMMAND_PATTERN,
  CF_RULE_COMMAND_PATTERN,
  SORT_COMMAND_PATTERN,
  FILTER_AREA_COMMAND_PATTERN,
  FILTER_COMMAND_PATTERN,
  REFILTER_COMMAND_PATTERN,
  OPEN_FILTER_PANEL_OPERATION,
  MOVE_RANGE_COMMAND,
  MOVE_ROWS_COMMAND,
  RANGE_SHIFT_COMMAND_PATTERN,
  AUTO_FILL_COMMAND,
  CF_EDIT_COMMAND_PATTERN,
  DV_EDIT_COMMAND_PATTERN,
  STRUCTURE_LOCK_COMMANDS,
  BLOCKED_COMMAND_PATTERN,
} from '../app-constants'
import { afterFullLoad, offerFullLoad } from '../after-full-load'
import { holdsArrayResults } from '../held-formulas'
import { commandLines, partedTable, tableMoveRefusal } from '../line-moves'
import { t } from '../i18n/locale'
import { watchKeptState } from '../undo-batch'
import { lazySheetScreenExtent } from '../file-cells'
import { runningCommand } from './running-command'

interface StructuralListenerDeps {
  readonly runtime: UniverRuntime
  readonly lazyWorkbookRef: RefObject<LazyWorkbookState | null>
  readonly setMessage: Dispatch<SetStateAction<string>>
  readonly chrome: SheetsChrome
  readonly pivotContext: () => PivotActionContext
}

function refused(deps: StructuralListenerDeps, sheetId: string, cells: unknown) {
  const reason =
    deps.lazyWorkbookRef.current &&
    formulaCheck(deps.runtime)(sheetId, collectCellFormulaTexts(cells))
  if (reason) deps.setMessage(reason)
  return !!reason
}

/** A paste past the grid's end adds lines, one of merged cells merges and one of cut cells moves them,
 *  all by mutations, which the command gates do not see. */
function refusedPaste(
  deps: StructuralListenerDeps,
  sheetId: string,
  changes: readonly IMutationInfo[],
) {
  const state = deps.lazyWorkbookRef.current
  const rearranged = changes.flatMap(({ id, params }) => {
    if (id === MOVE_RANGE_MUTATION) {
      const { from, to } = params as Record<'from' | 'to', { subUnitId: string }>
      return [from.subUnitId, to.subUnitId]
    }
    return ROW_COLUMN_MUTATIONS[id] || MERGE_MUTATIONS[id] ? [sheetId] : []
  })
  if (state && rearranged.some((id) => largeSheetFailure(state, id))) {
    deps.setMessage(t('appSheetTooLargeForLines'))
    return true
  }
  return refused(deps, sheetId, changes)
}

export function installFormulaGates(deps: StructuralListenerDeps) {
  const injector = deps.runtime.univer.__getInjector()
  const hook = { id: 'gladoffice.formula-limits', refusePaste: refusedPaste.bind(null, deps) }
  injector.get(ISheetClipboardService).addClipboardHook(hook)
  injector.get(IAutoFillService).addHook({
    id: hook.id,
    onBeforeSubmit({ subUnitId }, _direction, _type, cells) {
      if (refused(deps, subUnitId, cells)) throw new CanceledError()
    },
  })
}

export function installStructuralListener(deps: StructuralListenerDeps) {
  const { runtime, lazyWorkbookRef, setMessage, chrome, pivotContext } = deps
  /** the person agreed that the columns being deleted take fields from a PivotTable */
  let fieldsMayGo = false
  return runtime.univerAPI.addEvent(runtime.univerAPI.Event.BeforeCommandExecute, (event) => {
    const state = lazyWorkbookRef.current
    if (journalSuppression.active || !state) return
    if (bringForCommand(runtime, state, event)) return
    if (AXIS_ATTR_MUTATIONS[event.id]) {
      const { subUnitId } = event.params as { subUnitId: string }
      const visuals = state.file.visuals.filter((visual) => visual.sheetId === subUnitId)
      if (visuals.length)
        loadedWorkbookVisuals()?.keepSizes(
          runtime.univerAPI.getActiveWorkbook()!.getSheetBySheetId(subUnitId)!,
          visuals,
          linesAreItsOwn(state, subUnitId),
        )
    }
    // a command refused below never ends; the next one starts anew
    if (REFILTER_COMMAND_PATTERN.test(event.id))
      runningCommand.endStep = watchKeptState(runtime, state)
    const cut = holdToExcelLimits(event.id, event.params, runtime, state, runningCommand.copySource)
    if (cut) setMessage(cut)
    const options = event.options as { fromFormula?: boolean } | undefined
    // Clipboard, formatting and autofill can dispatch mutations directly.
    // Refuse chart-sheet writes before any model or journal change.
    if (
      !options?.fromFormula &&
      (event.id === COPY_SHEET_COMMAND ||
        event.id === SET_RANGE_VALUES_COMMAND ||
        STRUCTURAL_EDIT_COMMAND_PATTERN.test(event.id) ||
        (event.id.startsWith('sheet.mutation.') &&
          !SHEET_LIFECYCLE_MUTATIONS.has(event.id) &&
          event.id !== 'sheet.mutation.set-worksheet-row-auto-height') ||
        DV_MUTATIONS.has(event.id))
    ) {
      const params = event.params as
        | {
            subUnitId?: string
            from?: { subUnitId?: string }
            to?: { subUnitId?: string }
          }
        | undefined
      const sheetIds =
        event.id === MOVE_RANGE_MUTATION
          ? [params?.from?.subUnitId, params?.to?.subUnitId]
          : [
              params?.subUnitId ??
                runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId(),
            ]
      if (state.file.sheets.some((sheet) => sheet.chartSheet && sheetIds.includes(sheet.id))) {
        event.cancel = true
        setMessage(
          t(event.id === COPY_SHEET_COMMAND ? 'appChartSheetNoDuplicate' : 'appChartSheetNoEdit'),
        )
        return
      }
    }
    if (event.id === 'sheet.command.replace') {
      const { replacements } = event.params as { replacements: { subUnitId: string }[] }
      if (replacements.some((item) => refused(deps, item.subUnitId, item))) event.cancel = true
      return
    }
    // Not the mutation: a renamed sheet and Undo restate formulas that stood there before.
    if (event.id === SET_RANGE_VALUES_COMMAND) {
      if (options?.fromFormula) return
      const { subUnitId } = event.params as { subUnitId?: string }
      const id = subUnitId ?? runtime.univerAPI.getActiveWorkbook()!.getActiveSheet().getSheetId()
      if (refused(deps, id, event.params)) event.cancel = true
      return
    }
    if (CF_RULE_COMMAND_PATTERN.test(event.id)) {
      // The Univer panel offers rules base OOXML cannot hold (x14-only
      // icon sets, date-occurring, equal/notEqual average, …); block them
      // here instead of failing the whole save later.
      const rule = (
        event.params as
          | {
              rule?: { rule?: Record<string, unknown> & { type?: string; config?: unknown } }
            }
          | undefined
      )?.rule?.rule
      if (rule?.type === 'iconSet' && !iconSetSaveable(rule.config)) {
        event.cancel = true
        setMessage(t('appIconSetUnsupported'))
        return
      }
      if (rule && cfRuleUnsaveableReason(rule) !== null) {
        event.cancel = true
        setMessage(t('appCfRuleUnsaveable'))
        return
      }
    }
    if (STRUCTURAL_EDIT_COMMAND_PATTERN.test(event.id)) {
      const subUnitId =
        (event.params as { subUnitId?: string } | undefined)?.subUnitId ??
        runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
      if (subUnitId === undefined) return
      const lines = commandLines(runtime, event)
      const refusal = structuralFailure(state, subUnitId, event.id, lines)
      if (refusal) {
        event.cancel = true
        setMessage(t(refusal.messageKey!))
        return
      }
      const lost =
        event.id.includes('remove-col') && !fieldsMayGo
          ? lostPivotFields(runtime, state, subUnitId, lines)
          : []
      if (lost.length === 0) return
      event.cancel = true
      const [pivot, fields] = [
        lost.map((one) => one.pivot).join(', '),
        [...new Set(lost.flatMap((one) => one.fields))].join(', '),
      ]
      void chrome
        .confirm(t('appPivotFieldGoesAsk', { pivot, fields }), t('appPivotFieldGoes'))
        .then(async (agreed) => {
          if (!agreed) return
          fieldsMayGo = true
          await runtime.univerAPI.executeCommand(event.id, event.params)
        })
        .finally(() => (fieldsMayGo = false))
      return
    }
    const cleared = pivotsCleared(runtime, state, event)
    if (cleared.held || changesPivotCells(runtime, state, event)) {
      event.cancel = true
      setMessage(t('appPivotCellNoEdit'))
      return
    }
    if (cleared.pivots.length > 0) {
      // once they are out, the command finds only cells
      event.cancel = true
      deletePivots(pivotContext(), cleared.sheetId, cleared.pivots, () => {
        runtime.univerAPI.syncExecuteCommand(event.id, event.params)
      })
      return
    }
    if (
      SORT_COMMAND_PATTERN.test(event.id) ||
      FILTER_COMMAND_PATTERN.test(event.id) ||
      event.id === OPEN_FILTER_PANEL_OPERATION ||
      event.id === MOVE_RANGE_COMMAND ||
      event.id === MOVE_ROWS_COMMAND ||
      RANGE_SHIFT_COMMAND_PATTERN.test(event.id)
    ) {
      const subUnitId =
        (event.params as { subUnitId?: string } | undefined)?.subUnitId ??
        runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
      const isAddedSheet = subUnitId !== undefined && state.editJournal.sheets.added.has(subUnitId)
      const isFilter =
        FILTER_COMMAND_PATTERN.test(event.id) || event.id === OPEN_FILTER_PANEL_OPERATION
      // Filtering only hides rows, so it is safe on the complete data
      // even without live formulas — after a full preload it unlocks.
      // The panel itself is also gated: opened mid-stream it builds its
      // by-value counts from whatever happens to be loaded and reports
      // them as the column's content (24 rows of a value
      // whose real count was 125, 2 008 phantom blanks).
      if (isFilter && !isAddedSheet && !state.flags.preloadComplete) {
        event.cancel = true
        // A silent footer note read as "filtering is broken" — raise an
        // explicit offer to fully load instead.
        offerFullLoad(state, (dialog) => chrome.openDialog(dialog), setMessage, false)
        return
      }
      const large =
        !isFilter && !event.id.endsWith('.split-text-to-columns')
          ? largeSheetFailure(state, subUnitId ?? '')
          : null
      if (large) {
        event.cancel = true
        setMessage(t(large.messageKey!))
        return
      }
      // Sorting and range moves read/rewrite model content: partially
      // streamed data would silently produce wrong results, and in
      // value mode a rewrite would detach formula cells from their
      // sidecar-held formulas — those stay gated on formula mode.
      if (!isFilter && !isWholeInGrid(state, subUnitId ?? '')) {
        event.cancel = true
        offerFullLoad(state, (dialog) => chrome.openDialog(dialog), setMessage)
        return
      }
      const { unitId, range } = (event.params ?? {}) as { unitId?: string; range?: IRange }
      if (
        /\.(?:sort|reorder)-range$/.test(event.id) &&
        unitId !== undefined &&
        subUnitId !== undefined &&
        range &&
        holdsArrayResults(runtime, lazyWorkbookRef, { unitId, subUnitId }, range)
      ) {
        event.cancel = true
        const locale = runtime.univer.__getInjector().get(LocaleService)
        setMessage(locale.t('sheets-sort-ui.error.formula-array'))
        return
      }
      if (event.id === 'sheet.command.sort-range' && subUnitId !== undefined && range) {
        const held = heldNotice(runtime, state, { sheetId: subUnitId, range })
        if (held) setMessage(held)
      }
      const pivotRefusal = pivotMoveRefusal(state, subUnitId ?? '', event.id)
      if (pivotRefusal) {
        event.cancel = true
        setMessage(t(pivotRefusal))
        return
      }
      const table = event.id === MOVE_RANGE_COMMAND && tableMoveRefusal(runtime, state, event)
      if (table) {
        event.cancel = true
        setMessage(table)
        return
      }
      const parted = event.id === MOVE_ROWS_COMMAND && partedTable(runtime, state, event)
      if (parted) {
        event.cancel = true
        setMessage(t(parted))
        return
      }
      if (FILTER_AREA_COMMAND_PATTERN.test(event.id) && subUnitId !== undefined) {
        const to = (event.params ?? {}) as { range?: IRange }
        // the save has no place for a sheet's filter that reaches beyond a table
        const reaches = !!to.range && tableOverlapping(state, subUnitId, to.range, true) !== null
        const held = filterModelOf(runtime, subUnitId)
        const ofTable = held && state.filterOrigins.get(subUnitId)?.origin === 'table'
        if (to.range) to.range = filterAreaFor(state, subUnitId, to.range) ?? to.range
        if (!reaches && !ofTable) return
        event.cancel = true
        showToast(t(ofTable ? 'appTableFilterNoEdit' : 'appAutoFilterCreateFailed'), 'info')
      }
      return
    }
    if (event.id === AUTO_FILL_COMMAND && !state.flags.preloadComplete) {
      const target = (event.params as { targetRange?: IRange } | undefined)?.targetRange
      const subUnitId =
        (event.params as { subUnitId?: string } | undefined)?.subUnitId ??
        runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
      const loaded = subUnitId === undefined ? undefined : state.loadedRanges.get(subUnitId)
      const extent = subUnitId === undefined ? null : lazySheetScreenExtent(state, subUnitId)
      const beyondRow = extent?.rows ?? 0
      const beyondColumn = extent?.columns ?? 0
      const covered =
        target !== undefined &&
        (target.startRow >= beyondRow ||
          target.startColumn >= beyondColumn ||
          (loaded !== undefined &&
            target.startRow >= loaded.startRow &&
            target.endRow <= loaded.endRow &&
            target.startColumn >= loaded.startColumn &&
            target.endColumn <= loaded.endColumn))
      if (!covered) {
        event.cancel = true
        setMessage(t('appAutofillStreaming'))
      }
      return
    }
    const editsFormats = CF_EDIT_COMMAND_PATTERN.test(event.id)
    if (editsFormats || DV_EDIT_COMMAND_PATTERN.test(event.id)) {
      const applied = editsFormats ? state.appliedCfSheets : state.appliedDvSheets
      const subUnitId =
        (event.params as { subUnitId?: string } | undefined)?.subUnitId ??
        runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
      const isAddedSheet = subUnitId !== undefined && state.editJournal.sheets.added.has(subUnitId)
      // The save rewrites the whole section from Univer's model, so the
      // file's own rules must be in the model before any edit.
      if (!isAddedSheet && (subUnitId === undefined || !applied.has(subUnitId))) {
        event.cancel = true
        setMessage(t(editsFormats ? 'appSheetStillIndexing' : 'appDvNeedsIndexed'))
      }
      return
    }
    if (STRUCTURE_LOCK_COMMANDS.has(event.id) && workbookStructureLocked(state)) {
      event.cancel = true
      setMessage(t('appWorkbookStructureLocked'))
      return
    }
    // A copy, and a deleted sheet that Undo brings back, have the cells the grid had then.
    const afterLoad = (waiting: string, subUnitId: string | undefined) => {
      event.cancel = true
      const run = () => runtime.univerAPI.executeCommand(event.id, { ...event.params, subUnitId })
      afterFullLoad({ lazyWorkbookRef, setMessage }, waiting, run).catch(() => {})
    }
    if (event.id === REMOVE_SHEET_COMMAND && state.flags.preloadRunning) {
      afterLoad('', (event.params as { subUnitId?: string } | undefined)?.subUnitId)
      return
    }
    if (event.id === COPY_SHEET_COMMAND) {
      const subUnitId =
        (event.params as { subUnitId?: string } | undefined)?.subUnitId ??
        runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId()
      const isAddedSheet = subUnitId !== undefined && state.editJournal.sheets.added.has(subUnitId)
      const sheet = subUnitId === undefined ? undefined : lazySheetMeta(state, subUnitId)
      if (sheet && pivotAreas(state, sheet.id).length > 0) {
        event.cancel = true
        setMessage(t('appPivotSheetNoDuplicate'))
        return
      }
      if (sheet && state.sheetCopyProblems?.has(sheet.id)) {
        event.cancel = true
        setMessage(t('appDuplicateObjects'))
        return
      }
      // The save clones the worksheet part with its hidden and _xlnm.*
      // scoped names (a filter's _FilterDatabase, print areas) but fails
      // closed on modeled sheet-scoped names — reject those before the
      // copy so the user never sees Duplicate succeed and ⌘S fail. The
      // scan of the modeled names is the older-sidecar fallback.
      const sourceIndex = state.file.sheets.findIndex((candidate) => candidate.id === sheet?.id)
      const scopedNames =
        sheet?.hasScopedDefinedNames ??
        (sourceIndex >= 0 &&
          (state.file.definedNames ?? []).some((name) => name.sheetIndex === sourceIndex))
      if (!isAddedSheet && scopedNames) {
        event.cancel = true
        setMessage(t('appDuplicateScopedNames'))
        return
      }
      if (sheet && !isWholeInGrid(state, sheet.id)) {
        if (state.formulaMode && state.flags.preloadRunning)
          afterLoad(t('appCopyLoadingRange', { range: sheet.name }), sheet.id)
        else {
          event.cancel = true
          setMessage(t('appDuplicateNeedsFullLoad'))
        }
        return
      }
      if (subUnitId !== undefined) runningCommand.copySource = subUnitId
      return
    }
    if (BLOCKED_COMMAND_PATTERN.test(event.id)) {
      event.cancel = true
      setMessage(t('appMoveRowsColsUnsaved'))
    }
  })
}
