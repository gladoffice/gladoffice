// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * The ribbon command dispatcher. Extracted from App.tsx; the App component
 * passes a RibbonCommandContext built fresh per call so refs and state never
 * go stale. Page-layout, export and save flows stay in App and arrive here
 * as callbacks. The later parts of the dispatcher live in ribbon-actions/.
 */
import { formatAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import type { WorkbookOperation } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type { ApplyOutcome } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { SET_ROW_IS_AUTO_HEIGHT_COMMAND } from './autofit-multi-row'
import { fullRowSpans, fullColumnSpans } from './autofit-selection'
import { applyFormatPainterClick } from './format-painter'
import { nextSheetName } from './workbook-ops'
import {
  type ChartSeriesVisualState,
  transposeChartSeries,
} from '@gladoffice/xlsx-gateway/domain/chart-visual'
import type { WorkbookVisualObject, WorkbookChartEdit } from '../shared/desktop-api'
import {
  CHART_TYPE_COMMANDS,
  CHART_LEGEND_COMMANDS,
  CHART_LABEL_COMMANDS,
  CHART_PALETTES,
} from './app-constants'
import {
  type DataToolsContext,
  handleOutline,
  openAdvancedFilterDialog,
  handleImportCsv,
} from './data-tools-actions'
import { setWorkbookStructureLock } from './protection-actions'
import { pickNextError, runStreamedErrorCheck } from './error-checking'
import { isSheetRemoved, journalSize } from './edit-journal'
import { t } from './i18n/locale'
import type { ChromeDialog } from '../chrome/types'
import { type PivotActionContext, handleRefreshAllPivots } from './pivot-actions'
import { workbookStructureLocked, revealCellBelowFreeze } from './univer-sync'
import type { UniverRuntime, LazyWorkbookState } from './univer-state'
import type { VisualActionContext } from './visual-actions'
import type { ChartEditData, ShapeEditChanges, ChartDialogKind } from './WorkbookVisuals'
import { handleViewInsertCommand } from './ribbon-actions/view-insert-commands'

/** The App refs/state the ribbon dispatcher needs; built fresh per call. */
export interface RibbonCommandContext {
  univerRef: { readonly current: UniverRuntime | null }
  lazyWorkbookRef: { current: LazyWorkbookState | null }
  /// Imported workbooks: run workbook DSL ops through the shared executor
  /// (op-executor.ts), the same path AI proposals take.
  runOps: (
    ops: readonly WorkbookOperation[],
    successMessage?: string | null,
  ) => Promise<ApplyOutcome>
  traceArrowsRef: { current: { disposables: { dispose(): void }[]; nextId: number } }
  sparklineDisposablesRef: { current: { dispose(): void }[] }
  sparklineTimerRef: { current: ReturnType<typeof setTimeout> | null }
  chartEditRef: { readonly current: (chartPath: string, edit: ChartEditData) => void }
  shapeEditRef: { readonly current: (visualId: string, changes: ShapeEditChanges) => void }
  refreshSelectionFormatRef: { readonly current: () => void }
  selectedVisual: WorkbookVisualObject | null
  selectedChart: {
    readonly isPie: boolean
    readonly canLabel: boolean
    readonly seriesCount: number
    readonly categoryCount: number
    /// Current series (pending edits applied) for Switch Row/Column.
    readonly series: readonly ChartSeriesVisualState[]
  } | null
  setMessage: (message: string) => void
  setChartDialog: (dialog: { kind: ChartDialogKind; editKey: string }) => void
  /// Opens one of the chrome's dialogs (Svelte; see src/chrome).
  openDialog: (dialog: ChromeDialog) => void
  openRecommendedCharts: () => void
  setPendingEdits: (count: number) => void
  visualContext: () => VisualActionContext
  dataToolsContext: () => DataToolsContext
  pivotContext: () => PivotActionContext
  handlePageLayoutCommand: (rest: string) => void
  handleExportPdf: () => Promise<boolean>
  handlePrint: () => Promise<boolean>
  handleExportCsv: (format?: 'csv' | 'tsv') => Promise<void>
  handleExportHtml: () => Promise<void>
}

/// OOXML error literals (Formulas › Error Checking scans display values).
const ERROR_VALUE_PATTERN = /^#(DIV\/0!|N\/A|NAME\?|NULL!|NUM!|REF!|VALUE!|SPILL!|CALC!)/

export function handleRibbonCommand(ctx: RibbonCommandContext, command: string): void {
  const runtime = ctx.univerRef.current
  if (!runtime) return
  if (command === 'undo' || command === 'redo') {
    void runtime.univerAPI[command]()
    return
  }
  if (command.startsWith('error:')) {
    ctx.setMessage(command.slice('error:'.length))
    return
  }
  // From Text/CSV's dialog: `import-csv:<delimiter>:<decimal>`, empty for Automatic
  if (command.startsWith('import-csv:')) {
    const [delimiter, decimal] = command.slice('import-csv:'.length).split(':')
    handleImportCsv(ctx.dataToolsContext(), {
      delimiter: delimiter || undefined,
      decimal: decimal || undefined,
    })
    return
  }
  if (command === 'chart-select-data' || command === 'chart-format-pane') {
    const editKey = ctx.selectedVisual
      ? (ctx.selectedVisual.chartPath ?? ctx.selectedVisual.id)
      : undefined
    if (editKey) {
      ctx.setChartDialog({
        kind: command === 'chart-select-data' ? 'select-data' : 'format',
        editKey,
      })
    }
    return
  }
  // Chart Design tab commands act on the selected floating chart; file
  // charts key on their chart part path, in-memory ones on the visual id.
  if (command.startsWith('chart-') && command !== 'chart-delete') {
    const editKey = ctx.selectedVisual
      ? (ctx.selectedVisual.chartPath ?? ctx.selectedVisual.id)
      : undefined
    if (!editKey) return
    if (command.startsWith('chart-type-')) {
      const chartType = CHART_TYPE_COMMANDS.find((type) => command === `chart-type-${type}`)
      if (chartType) ctx.chartEditRef.current(editKey, { chartType })
    } else if (command.startsWith('chart-legend:')) {
      const legend = CHART_LEGEND_COMMANDS.find((pos) => command === `chart-legend:${pos}`)
      if (legend) ctx.chartEditRef.current(editKey, { legend })
    } else if (command.startsWith('chart-labels:')) {
      const labels = CHART_LABEL_COMMANDS.find((mode) => command === `chart-labels:${mode}`)
      // scatter/radar cannot save plot-level labels — fail here, not at ⌘S.
      if (labels && ctx.selectedChart?.canLabel) {
        ctx.chartEditRef.current(editKey, { dataLabels: labels })
      }
    } else if (command.startsWith('chart-grouping:')) {
      const grouping = (['clustered', 'stacked', 'percentStacked'] as const).find(
        (mode) => command === `chart-grouping:${mode}`,
      )
      if (grouping) ctx.chartEditRef.current(editKey, { grouping })
    } else if (command.startsWith('chart-colors:')) {
      const palette = CHART_PALETTES[command.slice('chart-colors:'.length)]
      if (!palette) return
      if (ctx.selectedChart?.isPie) {
        // Pie recolor varies by point, not by series.
        const count = Math.min(ctx.selectedChart.categoryCount, 64)
        if (count === 0) return
        ctx.chartEditRef.current(editKey, {
          pointColors: {
            '0': Object.fromEntries(
              Array.from({ length: count }, (_, index) => [
                String(index),
                palette[index % palette.length] ?? '#4472c4',
              ]),
            ),
          },
        })
        return
      }
      const count = Math.min(ctx.selectedChart?.seriesCount ?? 0, 24)
      if (count === 0) return
      ctx.chartEditRef.current(editKey, {
        seriesColors: Object.fromEntries(
          Array.from({ length: count }, (_, index) => [
            String(index),
            palette[index % palette.length] ?? '#4472c4',
          ]),
        ),
      })
    } else if (command.startsWith('chart-layout:')) {
      // Quick Layout presets: legend placement + data labels together,
      // labels picked per chart family (pie vs. axis charts).
      const labelsOn = ctx.selectedChart?.isPie ? ('category-percent' as const) : ('value' as const)
      const preset = {
        'chart-layout:1': { legend: 'right', dataLabels: labelsOn },
        'chart-layout:2': { legend: 'top', dataLabels: labelsOn },
        'chart-layout:3': { legend: 'bottom', dataLabels: 'none' },
        'chart-layout:4': { legend: 'none', dataLabels: labelsOn },
      }[command] as Pick<WorkbookChartEdit, 'legend' | 'dataLabels'> | undefined
      if (preset) {
        // Label-less families take the preset's legend only.
        const applied = ctx.selectedChart?.canLabel
          ? preset
          : { ...(preset.legend === undefined ? {} : { legend: preset.legend }) }
        ctx.chartEditRef.current(editKey, applied)
      }
    } else if (command.startsWith('chart-title:')) {
      ctx.chartEditRef.current(editKey, {
        title: command.slice('chart-title:'.length).slice(0, 255),
      })
    } else if (command.startsWith('chart-axis-cat:')) {
      const text = command.slice('chart-axis-cat:'.length).slice(0, 255)
      ctx.chartEditRef.current(editKey, { axisTitles: { category: text || null } })
    } else if (command.startsWith('chart-axis-val:')) {
      const text = command.slice('chart-axis-val:'.length).slice(0, 255)
      ctx.chartEditRef.current(editKey, { axisTitles: { value: text || null } })
    } else if (command === 'chart-switch-row-col') {
      const seriesSet = transposeChartSeries(ctx.selectedChart?.series ?? [], (n) =>
        t('appSeriesN', { n }),
      )
      if (seriesSet) ctx.chartEditRef.current(editKey, { seriesSet })
      else ctx.setMessage(t('appNoCategoriesToSwitch'))
    }
    return
  }
  if (command === 'chart-delete') {
    if (ctx.selectedVisual) ctx.shapeEditRef.current(ctx.selectedVisual.id, { remove: true })
    return
  }
  // Read-only-safe commands work on imported workbooks too.
  const worksheet = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()
  switch (command) {
    case 'find':
      void runtime.univerAPI.executeCommand('ui.operation.open-find-dialog')
      return
    case 'copy':
    case 'cut':
      // The sheet clipboard implementation registers on the shared UI
      // command ids.
      void runtime.univerAPI.executeCommand(`univer.command.${command}`)
      return
    case 'paste':
      // Paste falls back to the internal copy cache when the Clipboard API is
      // unavailable. It needs its paste type: Univer's permission check reads
      // `params.value` first and throws on a paste sent without params.
      void runtime.univerAPI.executeCommand('univer.command.paste', { value: 'default-paste' })
      return
    case 'paste-special:value':
      // Excel's Paste Special: Univer ships each variant as its own sheet
      // command, so they undo exactly like a plain paste.
      void runtime.univerAPI.executeCommand('sheet.command.paste-value')
      return
    case 'paste-special:formula':
      void runtime.univerAPI.executeCommand('sheet.command.paste-formula')
      return
    case 'paste-special:format':
      void runtime.univerAPI.executeCommand('sheet.command.paste-format')
      return
    case 'paste-special:col-width':
      void runtime.univerAPI.executeCommand('sheet.command.paste-col-width')
      return
    case 'paste-special:besides-border':
      void runtime.univerAPI.executeCommand('sheet.command.paste-besides-border')
      return
    case 'insert-sheet': {
      const workbook = runtime.univerAPI.getActiveWorkbook()
      if (!workbook) return
      if (ctx.lazyWorkbookRef.current) {
        const taken = workbook.getSheets().map((sheet) => sheet.getSheetName())
        void ctx.runOps([{ op: 'add_sheet', name: nextSheetName(taken) }], t('appSheetAdded'))
        return
      }
      if (workbookStructureLocked(ctx.lazyWorkbookRef.current)) {
        ctx.setMessage(t('appWorkbookStructureLocked'))
        return
      }
      try {
        workbook.insertSheet()
        ctx.setMessage(t('appSheetAdded'))
      } catch (error: unknown) {
        ctx.setMessage(error instanceof Error ? error.message : t('appSheetAddFailed'))
      }
      return
    }
    case 'format-painter':
    case 'format-painter:dblclick': {
      // Style deltas land as set-range-values mutations, so they journal
      // and save like any ribbon style edit.
      const action = applyFormatPainterClick(runtime, command === 'format-painter' ? 1 : 2)
      if (action === 'once') ctx.setMessage(t('appFormatCopied'))
      else if (action === 'lock') ctx.setMessage(t('appFormatPainterLocked'))
      return
    }
    case 'cf-open':
      // value 2 = the manage-rules list; other values preseed a new rule.
      void runtime.univerAPI.executeCommand('sheet.operation.open.conditional.formatting.panel', {
        value: 2,
      })
      return
    case 'dv-open':
      // Same trap as the CF panel: a missing params object silently no-ops.
      void runtime.univerAPI.executeCommand('data-validation.operation.open-validation-panel', {})
      return
    case 'sheet-protect': {
      const state = ctx.lazyWorkbookRef.current
      if (!state) {
        ctx.setMessage(t('appProtectionNeedsFile'))
        return
      }
      const sheetId = worksheet?.getSheetId()
      if (!sheetId || isSheetRemoved(state.editJournal, sheetId)) return
      const original = state.sheetProtections.get(sheetId)?.protected ?? false
      const current = state.editJournal.sheetProtection.get(sheetId) ?? original
      void ctx.runOps(
        [{ op: 'protect_sheet', sheetId, protected: !current }],
        !current ? t('appProtectionWillWrite') : t('appProtectionWillRemove'),
      )
      return
    }
    case 'workbook-protect': {
      const state = ctx.lazyWorkbookRef.current
      if (!state) {
        ctx.setMessage(t('appProtectionNeedsFile'))
        return
      }
      const current = workbookStructureLocked(state)
      if (setWorkbookStructureLock(state, !current) === 'password') {
        ctx.setMessage(t('appWorkbookProtectedWithPassword'))
        return
      }
      ctx.setPendingEdits(journalSize(state.editJournal))
      ctx.setMessage(
        !current ? t('appWorkbookProtectionWillWrite') : t('appWorkbookProtectionWillRemove'),
      )
      return
    }
    case 'outline-group:rows':
    case 'outline-group:cols':
    case 'outline-ungroup:rows':
    case 'outline-ungroup:cols':
    case 'outline-hide-detail:rows':
    case 'outline-hide-detail:cols':
    case 'outline-show-detail:rows':
    case 'outline-show-detail:cols': {
      const [action, axis] = command.slice('outline-'.length).split(':')
      handleOutline(
        ctx.dataToolsContext(),
        action as 'group' | 'ungroup' | 'hide-detail' | 'show-detail',
        axis as 'rows' | 'cols',
      )
      return
    }
    case 'fill-down':
    case 'fill-right':
      void runtime.univerAPI.executeCommand(
        command === 'fill-down' ? 'sheet.command.copy-down' : 'sheet.command.copy-right',
      )
      return
    case 'clear-contents':
      void runtime.univerAPI.executeCommand('sheet.command.clear-selection-content')
      return
    case 'clear-formats':
      void runtime.univerAPI.executeCommand('sheet.command.clear-selection-format')
      return
    case 'clear-all':
      void runtime.univerAPI.executeCommand('sheet.command.clear-selection-all')
      return
    case 'decimal-inc':
    case 'decimal-dec':
      // Univer's decimal commands read the displayed value's decimals for
      // General; SetNumfmt mutations journal like any format edit.
      void runtime.univerAPI.executeCommand(
        command === 'decimal-inc'
          ? 'sheet.command.numfmt.add.decimal.command'
          : 'sheet.command.numfmt.subtract.decimal.command',
      )
      return
    case 'filter-toggle':
      void runtime.univerAPI.executeCommand('sheet.command.smart-toggle-filter')
      return
    case 'autofit-row-height':
    case 'autofit-col-width': {
      if (!worksheet) return
      const selections = (worksheet.getSelection()?.getActiveRangeList() ?? []).map((range) =>
        range.getRange(),
      )
      if (selections.length === 0) return
      const ranges =
        command === 'autofit-row-height'
          ? fullRowSpans(selections, worksheet.getMaxColumns())
          : fullColumnSpans(selections, worksheet.getMaxRows())
      void runtime.univerAPI.executeCommand(
        command === 'autofit-row-height'
          ? SET_ROW_IS_AUTO_HEIGHT_COMMAND
          : 'sheet.command.set-col-auto-width',
        { ranges },
      )
      return
    }
    case 'refresh-all': {
      const error = handleRefreshAllPivots(ctx.pivotContext())
      if (error) ctx.setMessage(error)
      return
    }
    case 'error-checking': {
      const workbook = runtime.univerAPI.getActiveWorkbook()
      if (!workbook || !worksheet) return
      const lazyState = ctx.lazyWorkbookRef.current
      if (lazyState && !lazyState.flags.preloadComplete) {
        // Streamed: the cell matrix only holds loaded regions, so page the
        // whole underlying file instead (same approach as Ctrl+F). The jump
        // loads the hit's range before scrolling to it.
        void runStreamedErrorCheck({
          runtime,
          lazyWorkbookRef: ctx.lazyWorkbookRef,
          setMessage: ctx.setMessage,
          refreshSelectionEcho: () => ctx.refreshSelectionFormatRef.current(),
        })
        return
      }
      const errors: { row: number; column: number; value: string }[] = []
      worksheet
        .getSheet()
        .getCellMatrix()
        .forValue((row, column, cell) => {
          const value = cell?.v
          if (typeof value === 'string' && ERROR_VALUE_PATTERN.test(value)) {
            errors.push({ row, column, value })
          }
          return undefined
        })
      if (errors.length === 0) {
        ctx.setMessage(t('appNoErrorsFound'))
        return
      }
      // Step to the first error after the active cell, wrapping around, so
      // repeated clicks cycle through all of them (the streamed path's pick).
      const active = workbook.getActiveRange()
      const sheetId = worksheet.getSheetId()
      const next = pickNextError(
        errors.map((error) => ({ ...error, sheetId })),
        new Map([[sheetId, 0]]),
        sheetId,
        active ? active.getRow() : -1,
        active ? active.getColumn() : -1,
      )
      if (!next) return
      worksheet.getRange(next.row, next.column, 1, 1).activate()
      // Programmatic selection emits no SelectionChanged; refresh the echo.
      ctx.refreshSelectionFormatRef.current()
      void runtime.univerAPI.executeCommand('sheet.command.scroll-to-cell', {
        range: {
          startRow: next.row,
          endRow: next.row,
          startColumn: next.column,
          endColumn: next.column,
        },
      })
      ctx.setMessage(
        t('appErrorsFound', {
          count: errors.length,
          cell: formatAddress(next.row, next.column),
          value: next.value,
        }),
      )
      return
    }
    case 'filter-reapply':
      void runtime.univerAPI.executeCommand('sheet.command.re-calc-filter')
      return
    case 'filter-clear':
      void runtime.univerAPI.executeCommand('sheet.command.clear-filter-criteria')
      return
    case 'filter-advanced':
      if (!worksheet) return
      if (!worksheet.getFilter()) {
        // No auto-filter yet: create one over the smart selection first
        // (the filter-toggle equivalent), then open on the fresh range.
        void runtime.univerAPI
          .executeCommand('sheet.command.smart-toggle-filter')
          .then(() => openAdvancedFilterDialog(ctx.dataToolsContext()))
        return
      }
      openAdvancedFilterDialog(ctx.dataToolsContext())
      return
    case 'insert-symbol':
      ctx.openDialog({ kind: 'symbol' })
      return
    case 'recommended-charts-open':
      ctx.openRecommendedCharts()
      return
    case 'insert-icons':
      ctx.openDialog({ kind: 'icons' })
      return
    case 'insert-equation':
      ctx.openDialog({ kind: 'equation' })
      return
    case 'import-csv':
      // the delimiter first; its OK runs `import-csv:<delimiter>:<decimal>` (spreadsheet.md, CSV delimiter)
      ctx.openDialog({ kind: 'csv-delimiter', reopen: false })
      return
    case 'insert-checkbox': {
      // The DV command gate in App cancels this (with its own message) while
      // the sheet's file rules are still streaming in.
      const active = runtime.univerAPI.getActiveWorkbook()?.getActiveRange()
      if (!active) {
        ctx.setMessage(t('appSelectCellFirst'))
        return
      }
      active.setDataValidation(runtime.univerAPI.newDataValidation().requireCheckbox().build())
      return
    }
    case 'note-open':
      // Opens the note editor popup at the primary selected cell; the
      // journal snapshots the sheet's notes and ⌘S writes legacy comments.
      void runtime.univerAPI.executeCommand('sheet.operation.add-note-popup')
      return
    case 'note-delete': {
      const active = runtime.univerAPI.getActiveWorkbook()?.getActiveRange()
      if (ctx.lazyWorkbookRef.current && worksheet && active) {
        void ctx.runOps(
          [
            {
              op: 'set_note',
              sheetId: worksheet.getSheetId(),
              address: formatAddress(active.getRow(), active.getColumn()),
              text: null,
            },
          ],
          null,
        )
        return
      }
      void runtime.univerAPI.executeCommand('sheet.command.delete-note')
      return
    }
    case 'note-prev':
    case 'note-next': {
      const workbook = runtime.univerAPI.getActiveWorkbook()
      const sheet = workbook?.getActiveSheet()
      const active = workbook?.getActiveRange()
      if (!sheet || !active) return
      const notes = [...sheet.getNotes()].sort((a, b) => a.row - b.row || a.col - b.col)
      if (notes.length === 0) {
        ctx.setMessage(t('appNoNotesOnSheet'))
        return
      }
      const row = active.getRow()
      const column = active.getColumn()
      // Reading order with wrap-around, like Excel's Previous/Next Comment.
      const target =
        command === 'note-next'
          ? (notes.find((note) => note.row > row || (note.row === row && note.col > column)) ??
            notes[0])
          : ([...notes]
              .reverse()
              .find((note) => note.row < row || (note.row === row && note.col < column)) ??
            notes[notes.length - 1])
      if (!target) return
      sheet.getRange(target.row, target.col, 1, 1).activate()
      void revealCellBelowFreeze(sheet, target.row, target.col)
      void runtime.univerAPI.executeCommand('sheet.operation.add-note-popup')
      return
    }
    case 'note-show-toggle':
      // Pins/unpins the popup of the note at the selection (no-op elsewhere).
      void runtime.univerAPI.executeCommand('sheet.command.toggle-note-popup')
      return
  }
  handleViewInsertCommand(ctx, command, runtime, worksheet)
}

export { parseStyleCommand } from './ribbon-actions/style-commands'
