// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * AI change-plan builders for the sheets renderer.
 *
 * proposeOperations validates agent-provided DSL operations and builds a
 * preview plan.
 * Extracted from App.tsx; App-scope state comes in through PlanContext.
 * The gates and the streamed-formula helpers live in plan-operations/.
 */
import {
  parseRange,
  rangeCellCount,
  columnIndex,
  formatAddress,
  columnLabel,
  parseAddress,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import {
  CHART_EDIT_TYPES,
  applyChartStateEdit,
  chartCellLimitError,
  chartDataFromColumns,
  chartDataFromValues,
} from '@gladoffice/xlsx-gateway/domain/chart-visual'
import { seriesDataProblem } from '@gladoffice/sheets-core/chart-series'
import { tableMoveError } from '@gladoffice/sheets-core/table-edits'
import type { InMemoryWorkbookAdapter } from '@gladoffice/xlsx-gateway/domain/in-memory-workbook'
import { statisticsProblem } from '@gladoffice/xlsx-gateway/glad/chart-statistics'
import { PASSWORD_REFUSAL } from '@gladoffice/xlsx-gateway/glad/sheet-protection-wish'
import { sortKeyError, sortKeys } from '@gladoffice/xlsx-gateway/glad/sort-keys'
import {
  type WorkbookOperation,
  workbookCommandBatchSchema,
  MAX_EXPANDED_CELL_OPS,
  expandToPrimitiveOps,
  copyTargetBounds,
  isLayoutOp,
  isStructuralOp,
  convertToValuesBatchError,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import type { ChangePlan, ApplyOutcome } from '@gladoffice/xlsx-gateway/domain/workbook.types'
import { isSheetRemoved } from './edit-journal'
import { fillFormulaCostError, lazyFormulaCostSheets, quadraticFormulaError } from './formula-cost'
import { themeSchemes, COLOR_SCHEMES, FONT_SCHEMES } from './themes'
import { buildLazyChangePlan } from './lazy-plan'
import {
  lazyWorkbookCellReader,
  normalizeLinkTarget,
  protectSheetGuard,
  lazyRangeEditable,
  lazyCellEditable,
  shownRangeValues,
} from './univer-sync'
import { pivotToDelete } from './pivot-delete'
import { pivotAreas, pivotDefinition, sheetPivots } from './sheet-pivots'
import { tablesOn } from './table-references'
import { visualDescribable } from './visual-edit-sync'
import { tableAndDefinedNames } from './workbook-names'
import type { UniverRuntime, LazyWorkbookState } from './univer-state'
import { convertibleType } from './visual-state'
import { isOwnPicture } from './media-data-url'
import {
  cellPicturesFailure,
  editPivotTarget,
  rewriteAfterWriteError,
  lazyGateError,
  moveAfterWriteError,
} from './plan-operations/gates'
import {
  type StreamedRefSheet,
  streamedRefSheetList,
  collectStreamedFormulaPrecedents,
  streamedPinBudgetError,
  demoFormulaCostSheets,
  formulaOperations,
} from './plan-operations/streamed-refs'

/** App-scope state the plan builders need, threaded explicitly. */
export interface PlanContext {
  readonly adapterRef: { readonly current: InMemoryWorkbookAdapter }
  readonly univerRef: { readonly current: UniverRuntime | null }
  readonly lazyWorkbookRef: { readonly current: LazyWorkbookState | null }
  readonly lazyPreviewRef: {
    current: { sessionId: string; sheetId: string; plan: ChangePlan } | null
  }
  readonly autoApplySafePlan: (plan: ChangePlan) => Promise<ApplyOutcome>
}

/** shared by the agent's propose_operations tool; identical validation and
 * CAS/streaming-guard checks as handlePlan/handleLazyPlan, just fed
 * AI-provided operations instead of the regex planner's output. */
export function proposeOperations(
  ctx: PlanContext,
  operations: readonly WorkbookOperation[],
  summary: string,
): { ok: true; plan: ChangePlan; applied: Promise<ApplyOutcome> } | { ok: false; error: string } {
  const state = ctx.lazyWorkbookRef.current
  if (state) {
    const worksheet = ctx.univerRef.current?.univerAPI.getActiveWorkbook()?.getActiveSheet()
    if (!worksheet) return { ok: false, error: 'No workbook is open.' }
    const sheetId = worksheet.getSheetId()
    try {
      const batch = workbookCommandBatchSchema.parse({
        dslVersion: 1,
        transactionId: `agent-${crypto.randomUUID()}`,
        baseRevision: 0,
        summary,
        operations,
      })
      const rewriteError = rewriteAfterWriteError(batch.operations)
      if (rewriteError) return { ok: false, error: rewriteError }
      // as Excel, which asks for the password before cells or ranges of the sheet are opened
      const opens = batch.operations.some(
        (op) =>
          (op.op === 'set_allow_edit_ranges' ||
            (op.op === 'format_range' && op.format.locked === false)) &&
          state.sheetProtections.get(op.sheetId)?.hasPassword,
      )
      if (opens) return { ok: false, error: PASSWORD_REFUSAL }
      // find_replace and sort_range plan against the grid; unloaded cells
      // read as empty and would silently miss matches / sort real rows as
      // blanks — fail early instead. Ranges above the per-cell expansion cap
      // are exempt: they stay range-level and the apply executor loads each
      // chunk before scanning it.
      for (const [index, operation] of batch.operations.entries()) {
        if (operation.op === 'move_range') {
          const error = tableMoveError(
            operation,
            (id) => tablesOn(state, id),
            batch.operations.slice(0, index),
            tableAndDefinedNames(ctx.univerRef.current!, state),
          )
          if (error) return { ok: false, error }
        }
        const pictures = cellPicturesFailure(state, operation)
        if (pictures) return { ok: false, error: pictures.reason }
        if (operation.op !== 'find_replace' && operation.op !== 'sort_range') continue
        const bounds = parseRange(operation.range)
        if (rangeCellCount(bounds) > MAX_EXPANDED_CELL_OPS) continue
        const loaded = state.loadedRanges.get(operation.sheetId)
        const rangeLoaded =
          state.formulaMode ||
          (loaded !== undefined &&
            bounds.startRow >= loaded.startRow &&
            bounds.endRow <= loaded.endRow &&
            bounds.startColumn >= loaded.startColumn &&
            bounds.endColumn <= loaded.endColumn)
        if (!rangeLoaded) {
          return {
            ok: false,
            error: `The ${operation.op} range is not fully loaded yet — read_range it first (that loads it), then retry.`,
          }
        }
      }
      const workbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
      if (!workbook) return { ok: false, error: 'No workbook is open.' }
      const reader = lazyWorkbookCellReader(workbook)
      // Built on first formula write of a streamed workbook (memoized):
      // current sheet names with file extents for the streaming-mode
      // precedent collector; the apply path pins the collected cells.
      const streamedNeeds = new Map<string, Set<number>>()
      let refSheets: StreamedRefSheet[] | undefined
      let costSheets: ReturnType<typeof lazyFormulaCostSheets>
      // Bulk writes seen so far in this batch, per sheet. Apply runs the
      // structural lane (fill/copy/visual ops) in op order BEFORE cell
      // changes, so a later add_chart can chart data an earlier fill/copy in
      // the same batch writes — the pre-apply grid can't be probed for it.
      // set_cell/set_range data does NOT count: it lands after the chart.
      type CellBounds = { startRow: number; endRow: number; startColumn: number; endColumn: number }
      const pendingBulkWrites = new Map<string, CellBounds[]>()
      const recordPendingWrite = (sheetId: string, range: CellBounds) => {
        const ranges = pendingBulkWrites.get(sheetId) ?? []
        ranges.push(range)
        pendingBulkWrites.set(sheetId, ranges)
      }
      // Single-cell writes land after every range copy, so a copy of a cell
      // an earlier op wrote would read its old value.
      const pendingCellWrites = new Map<string, { row: number; column: number }[]>()
      const expanded = expandToPrimitiveOps(batch.operations, reader, true)
      for (const [index, operation] of expanded.entries()) {
        if (operation.op === 'move_range') {
          const error = moveAfterWriteError(
            operation,
            expanded.slice(0, index),
            (id) => workbook.getSheetBySheetId(id)?.getSheetName() ?? '',
          )
          if (error) return { ok: false, error }
          recordPendingWrite(operation.sheetId, copyTargetBounds(operation))
        } else if (
          operation.op === 'set_cell' ||
          operation.op === 'set_formula' ||
          operation.op === 'clear_cell'
        ) {
          const cells = pendingCellWrites.get(operation.sheetId) ?? []
          cells.push(parseAddress(operation.address))
          pendingCellWrites.set(operation.sheetId, cells)
        } else if (operation.op === 'fill_range') {
          recordPendingWrite(operation.sheetId, parseRange(operation.target))
        } else if (operation.op === 'copy_range') {
          const source = parseRange(operation.source)
          const written = pendingCellWrites
            .get(operation.sourceSheetId ?? operation.sheetId)
            ?.find(
              (cell) =>
                cell.row >= source.startRow &&
                cell.row <= source.endRow &&
                cell.column >= source.startColumn &&
                cell.column <= source.endColumn,
            )
          if (written) {
            return {
              ok: false,
              error:
                `copy_range from ${operation.source} reads ${formatAddress(written.row, written.column)}, ` +
                'which an earlier op in this batch writes — cell writes apply after range copies, so ' +
                'the copy would take the old value. Propose the copy in a separate batch after this one.',
            }
          }
          recordPendingWrite(operation.sheetId, copyTargetBounds(operation))
        } else if (operation.op === 'set_theme') {
          const { unknown } = themeSchemes(operation)
          if (unknown)
            return {
              ok: false,
              error: `set_theme: unknown ${unknown}. Themes and colors: ${COLOR_SCHEMES.map((entry) => entry.id).join(', ')}; fonts: ${FONT_SCHEMES.map((entry) => entry.id).join(', ')}.`,
            }
        }
        // Every sheet-addressed op must reference an existing sheet BEFORE the
        // batch starts applying: apply routes through sheetById and a mid-batch
        // throw would leave earlier ops committed while the tool reports the
        // workbook unchanged.
        if (
          'sheetId' in operation &&
          typeof operation.sheetId === 'string' &&
          !workbook.getSheetBySheetId(operation.sheetId)
        ) {
          return {
            ok: false,
            error: `Unknown sheet: ${operation.sheetId} (use an id from get_workbook_context)`,
          }
        }
        const gateError = lazyGateError(state, operation)
        if (gateError) return { ok: false, error: gateError }
        if (operation.op === 'edit_chart') {
          const visual = [...state.file.visuals, ...state.editJournal.visualAdds].find(
            (candidate) =>
              candidate.chartPath === operation.chartPath || candidate.id === operation.chartPath,
          )
          if (!visual?.chart) {
            return { ok: false, error: `Unknown chart: ${operation.chartPath}` }
          }
          // Save-time chart patching fails closed on non-convertible plots;
          // reject here so the user never sees Apply succeed and ⌘S fail.
          if (operation.chartType !== undefined && convertibleType(visual.chart) === null) {
            return {
              ok: false,
              error: `Chart ${operation.chartPath} cannot be converted to another type (only single-plot column/bar/line/area/pie/doughnut charts can).`,
            }
          }
          if (
            operation.axisTitles !== undefined &&
            visual.chart.chartTypes.some((type) => /pie|doughnut/i.test(type))
          ) {
            return {
              ok: false,
              error: 'Pie/doughnut charts have no axes — axisTitles does not apply.',
            }
          }
          if (operation.grouping !== undefined) {
            const targetTypes =
              operation.chartType !== undefined
                ? (CHART_EDIT_TYPES[operation.chartType]?.chartTypes ?? [])
                : visual.chart.chartTypes
            if (!targetTypes.some((type) => /^(barChart|lineChart|areaChart)$/.test(type))) {
              return { ok: false, error: 'Only bar, line, and area charts support grouping.' }
            }
          }
          const pending = state.editJournal.chartEdits.get(operation.chartPath)
          const chart = applyChartStateEdit(visual.chart, pending)
          const types = CHART_EDIT_TYPES[operation.chartType ?? '']?.chartTypes ?? chart.chartTypes
          const seriesProblem =
            statisticsProblem(types, chart.series.length, operation) ??
            seriesDataProblem(chart, operation)
          if (seriesProblem)
            return { ok: false, error: `Chart ${operation.chartPath}: ${seriesProblem}` }
          for (const entry of operation.seriesData ?? []) {
            if (entry.sheetId !== undefined && !workbook?.getSheetBySheetId(entry.sheetId)) {
              return { ok: false, error: `Unknown sheet: ${entry.sheetId}` }
            }
          }
          continue
        }
        if (operation.op === 'edit_shape') {
          const visual = state.editJournal.visualAdds.find(
            (candidate) => candidate.id === operation.visualId,
          )
          if (!visual || visual.kind !== 'shape') {
            return {
              ok: false,
              error:
                `No editable shape "${operation.visualId}" — only shapes added this session can be edited` +
                ' (ids come from read_sheet_features); shapes that came with the file cannot be modified.',
            }
          }
          continue
        }
        if (operation.op === 'set_alt_text') {
          if (!visualDescribable(state, operation.visualId))
            return { ok: false, error: `No visual to describe: ${operation.visualId}` }
          continue
        }
        if (operation.op === 'delete_visual') {
          const exists = [...state.file.visuals, ...state.editJournal.visualAdds].some(
            (candidate) =>
              candidate.id === operation.visualId || candidate.chartPath === operation.visualId,
          )
          if (!exists) return { ok: false, error: `Unknown visual: ${operation.visualId}` }
          continue
        }
        if (operation.op === 'delete_table') {
          const exists = state.editJournal.tableAdds.some(
            (table) =>
              table.sheetId === operation.sheetId &&
              table.name.toLowerCase() === operation.tableName.toLowerCase(),
          )
          if (!exists) {
            return {
              ok: false,
              error: `Table "${operation.tableName}" does not exist or was not created this session — tables that came with the file cannot be deleted yet.`,
            }
          }
          continue
        }
        if (
          operation.op === 'add_chart' ||
          operation.op === 'add_shape' ||
          operation.op === 'add_image'
        ) {
          if (
            operation.op === 'add_image' &&
            !/^https?:\/\//i.test(operation.path) &&
            !/^attachment:\d+$/.test(operation.path) &&
            !isOwnPicture(operation.path) &&
            !/\.(png|jpe?g|gif)$/i.test(operation.path)
          ) {
            return {
              ok: false,
              error:
                'Only PNG/JPEG/GIF images are supported (judged by extension; URLs are validated on download).',
            }
          }
          const targetSheet = workbook?.getSheetBySheetId(operation.sheetId)
          if (!targetSheet || isSheetRemoved(state.editJournal, operation.sheetId)) {
            return { ok: false, error: `Unknown sheet: ${operation.sheetId}` }
          }
          if (operation.op === 'add_chart') {
            const bounds = parseRange(operation.dataRange)
            const { columns } = operation
            const limit = chartCellLimitError(bounds, columns)
            if (limit) return { ok: false, error: limit }
            // The grid only holds streamed-in cells, so an empty read is a
            // data problem only when the range is actually loaded; apply
            // reads the real values through the sidecar either way.
            const loaded = state.loadedRanges.get(operation.sheetId)
            const rangeLoaded =
              state.formulaMode ||
              (loaded !== undefined &&
                bounds.startRow >= loaded.startRow &&
                bounds.endRow <= loaded.endRow &&
                bounds.startColumn >= loaded.startColumn &&
                bounds.endColumn <= loaded.endColumn)
            // An earlier fill/copy in this batch may be about to write the
            // chart's data (same apply lane, runs first) — the grid can't
            // show it yet, so skip the numeric probe for those.
            const writtenThisBatch = (pendingBulkWrites.get(operation.sheetId) ?? []).some(
              (write) =>
                write.startRow <= bounds.endRow &&
                write.endRow >= bounds.startRow &&
                write.startColumn <= bounds.endColumn &&
                write.endColumn >= bounds.startColumn,
            )
            if (!rangeLoaded || writtenThisBatch) continue
            const { values } = shownRangeValues(
              state,
              operation.sheetId,
              targetSheet,
              operation.dataRange,
              bounds,
            )
            if (columns) {
              try {
                chartDataFromColumns(values, columns, bounds)
              } catch (error) {
                return { ok: false, error: (error as Error).message }
              }
            } else if (!chartDataFromValues(values)) {
              return {
                ok: false,
                error:
                  'The chart dataRange needs at least one numeric column. ' +
                  'set_cell/set_range data lands after charts within a batch — write the data in ' +
                  'one batch, then add the chart in the next.',
              }
            }
          }
          continue
        }
        if (operation.op === 'add_pivot') {
          // Aggregation reads the on-screen grid; a partially streamed source
          // would silently produce wrong totals — fail closed like refresh_pivot.
          if (!state.formulaMode || !state.flags.preloadComplete) {
            return {
              ok: false,
              error:
                'add_pivot needs the fully-loaded mode — this workbook is streamed in partially. ' +
                'Build a formula aggregation table instead (SUMIFS fallback in the pivot guide), ' +
                'and tell the user the result is a formula summary, not a native pivot table.',
            }
          }
          continue
        }
        if (operation.op === 'edit_pivot') {
          // The Edit PivotTable dialog's checks, on the pivot at `cell`.
          if (!state.formulaMode || !state.flags.preloadComplete) {
            return {
              ok: false,
              error:
                'edit_pivot needs the fully-loaded mode — this workbook is streamed in partially.',
            }
          }
          const target = editPivotTarget(state, ctx.univerRef.current, operation)
          if ('error' in target) return { ok: false, error: target.error }
          continue
        }
        if (operation.op === 'delete_pivot') {
          if (!state.flags.preloadComplete)
            return {
              ok: false,
              error: 'delete_pivot: the workbook is still loading — retry shortly.',
            }
          const pivot = pivotToDelete(state, operation)
          if ('error' in pivot) return { ok: false, error: pivot.error }
          continue
        }
        if (operation.op === 'refresh_pivot') {
          const sheetMeta = state.file.sheets.find((sheet) => sheet.id === operation.sheetId)
          if (!sheetMeta) return { ok: false, error: `Unknown sheet: ${operation.sheetId}` }
          const pivots = sheetPivots(state, sheetMeta.id)
          if (pivots.length === 0) {
            return { ok: false, error: 'This sheet has no pivot tables.' }
          }
          if (!state.formulaMode || !state.flags.preloadComplete) {
            return {
              ok: false,
              error:
                'Refreshing pivot tables needs the fully-loaded mode — this workbook is too large and was only streamed in.',
            }
          }
          for (const pivot of pivots) {
            const definition = pivotDefinition(state, pivot.path)
            if (definition && definition.unsupported.length > 0) {
              return {
                ok: false,
                error: `Pivot table ${pivot.path} does not support recompute: ${definition.unsupported.join('; ')}`,
              }
            }
          }
          continue
        }
        if (operation.op === 'set_hyperlink') {
          if (operation.target !== null && normalizeLinkTarget(operation.target) === null) {
            return {
              ok: false,
              error:
                'set_hyperlink target must be a URL (https://…) or a sheet reference like Sheet1!A1.',
            }
          }
          continue
        }
        if (operation.op === 'protect_sheet') {
          const guard = protectSheetGuard(state, operation)
          if (guard) return { ok: false, error: guard }
          continue
        }
        if (operation.op === 'duplicate_sheet') {
          const isAdded = state.editJournal.sheets.added.has(operation.sheetId)
          const sheetMeta = state.file.sheets.find((sheet) => sheet.id === operation.sheetId)
          if (pivotAreas(state, operation.sheetId).length > 0) {
            return {
              ok: false,
              error: 'This sheet contains a PivotTable — duplicating it is not supported yet.',
            }
          }
          const problem = state.sheetCopyProblems?.get(operation.sheetId)
          if (problem !== undefined) return { ok: false, error: problem }
          // The save clones the worksheet part with its hidden and _xlnm.*
          // scoped names but fails closed on modeled sheet-scoped names;
          // catching those here keeps the failure out of the
          // apply-ok-save-fail gap. The scan of the modeled names is the
          // older-sidecar fallback.
          const fileIndex = state.file.sheets.findIndex((sheet) => sheet.id === operation.sheetId)
          const scopedNames =
            sheetMeta?.hasScopedDefinedNames ??
            (fileIndex >= 0 &&
              (state.file.definedNames ?? []).some((name) => name.sheetIndex === fileIndex))
          if (!isAdded && scopedNames) {
            return {
              ok: false,
              error:
                'This sheet has sheet-scoped defined names — duplicating it is not supported yet. ' +
                'Copy its data instead: add_sheet a new sheet and copy_range the used range across.',
            }
          }
          continue
        }
        if (
          operation.op === 'fill_range' ||
          operation.op === 'clear_range' ||
          operation.op === 'copy_range' ||
          operation.op === 'move_range' ||
          operation.op === 'convert_to_values' ||
          operation.op === 'find_replace' ||
          operation.op === 'sort_range' ||
          operation.op === 'remove_duplicates' ||
          operation.op === 'text_to_columns'
        ) {
          // Range-level bulk ops (fill / copy / convert / large clear,
          // find_replace and sort_range): validate the whole target rectangle
          // at once — the per-cell checks below would never see these because
          // they are not expanded. (find_replace / sort_range only arrive
          // here above the expansion cap.) Unloaded target regions are fine:
          // the apply executor loads them chunk by chunk.
          const targetSheet = workbook?.getSheetBySheetId(operation.sheetId)
          if (!targetSheet || isSheetRemoved(state.editJournal, operation.sheetId)) {
            return { ok: false, error: `Unknown sheet: ${operation.sheetId}` }
          }
          const bounds =
            operation.op === 'fill_range'
              ? parseRange(operation.target)
              : operation.op === 'copy_range' || operation.op === 'move_range'
                ? copyTargetBounds(operation)
                : parseRange(operation.range)
          // A filtered copy's height is only known once the source is read;
          // check the anchor row + column span here, the matched-row fit at
          // apply time (which fails loud with the actual counts).
          const gridBounds =
            operation.op === 'copy_range' && operation.filterColumn !== undefined
              ? { ...bounds, endRow: bounds.startRow }
              : bounds
          if (
            gridBounds.endRow >= targetSheet.getMaxRows() ||
            gridBounds.endColumn >= targetSheet.getMaxColumns()
          ) {
            return {
              ok: false,
              error:
                `The target range extends beyond the sheet grid (${targetSheet.getMaxRows()} rows × ` +
                `${targetSheet.getMaxColumns()} columns) — stay within it, or insert rows/columns first.`,
            }
          }
          if (
            pivotAreas(state, operation.sheetId).some(
              (range) =>
                bounds.startRow <= range.endRow &&
                bounds.endRow >= range.startRow &&
                bounds.startColumn <= range.endColumn &&
                bounds.endColumn >= range.startColumn,
            )
          ) {
            return {
              ok: false,
              error:
                'The target range overlaps a pivot table output region; those cells are read-only. ' +
                'If the source data changed, recompute with refresh_pivot instead.',
            }
          }
          if (operation.op === 'sort_range') {
            const keyError = sortKeyError(sortKeys(operation), operation.range)
            if (keyError) return { ok: false, error: keyError }
            if (bounds.startRow + (operation.hasHeader ? 1 : 0) >= bounds.endRow) {
              return { ok: false, error: 'The sort range needs at least two data rows.' }
            }
          }
          if (operation.op === 'copy_range' || operation.op === 'move_range') {
            // Source loadedness is NOT required: the executor reads it chunk
            // by chunk. No fill-style cost guard either — every copied
            // formula evaluates exactly once, the same load the originals
            // already impose on the engine.
            const sourceSheetId = operation.sourceSheetId ?? operation.sheetId
            const sourceSheet = workbook?.getSheetBySheetId(sourceSheetId)
            if (!sourceSheet || isSheetRemoved(state.editJournal, sourceSheetId)) {
              return { ok: false, error: `Unknown sheet: ${sourceSheetId}` }
            }
            const sourceBounds = parseRange(operation.source)
            if (
              sourceBounds.endRow >= sourceSheet.getMaxRows() ||
              sourceBounds.endColumn >= sourceSheet.getMaxColumns()
            ) {
              return {
                ok: false,
                error:
                  `The source range ${operation.source} extends beyond the source sheet grid ` +
                  `(${sourceSheet.getMaxRows()} rows × ${sourceSheet.getMaxColumns()} columns) — ` +
                  'take only cells that exist.',
              }
            }
          }
          if (operation.op === 'fill_range') {
            const sourceSheetId = operation.sourceSheetId ?? operation.sheetId
            const sourceSheet = workbook?.getSheetBySheetId(sourceSheetId)
            if (!sourceSheet || isSheetRemoved(state.editJournal, sourceSheetId)) {
              return { ok: false, error: `Unknown sheet: ${sourceSheetId}` }
            }
            const sourceBounds = parseRange(operation.source)
            // The source must already be in the grid: its real contents are
            // copied (and its formulas cost-checked) synchronously here.
            if (!lazyRangeEditable(state, sourceSheetId, sourceBounds)) {
              return {
                ok: false,
                error:
                  'The fill source is not loaded yet — read_range the source first (that loads it), then retry the fill.',
              }
            }
            // Each source formula evaluates once per filled copy; reject
            // fills whose total cost would freeze the formula engine.
            const copies = rangeCellCount(bounds) / rangeCellCount(sourceBounds)
            for (let row = sourceBounds.startRow; row <= sourceBounds.endRow; row += 1) {
              for (
                let column = sourceBounds.startColumn;
                column <= sourceBounds.endColumn;
                column += 1
              ) {
                const formula = sourceSheet.getRange(formatAddress(row, column)).getFormula()
                if (!formula) continue
                const costError = fillFormulaCostError(
                  formula,
                  copies,
                  bounds.endRow - sourceBounds.endRow,
                  bounds.endColumn - sourceBounds.endColumn,
                  targetSheet.getSheetName(),
                  (costSheets ??= lazyFormulaCostSheets(workbook)),
                )
                if (costError) return { ok: false, error: costError }
              }
            }
          }
          continue
        }
        if (operation.op === 'goal_seek') continue
        if (
          operation.op === 'rename_sheet' ||
          operation.op === 'format_range' ||
          isLayoutOp(operation) ||
          isStructuralOp(operation)
        ) {
          // Row/column inserts and deletes must anchor on an existing grid
          // line: Univer rejects out-of-bounds anchors AFTER the plan is
          // accepted — the command silently no-ops and the grid pops a
          // misleading "range is protected" permission dialog. Fail here
          // with an actionable error instead.
          if (
            operation.op === 'insert_rows' ||
            operation.op === 'delete_rows' ||
            operation.op === 'insert_cols' ||
            operation.op === 'delete_cols'
          ) {
            const targetSheet = workbook?.getSheetBySheetId(operation.sheetId)
            if (!targetSheet || isSheetRemoved(state.editJournal, operation.sheetId)) {
              return { ok: false, error: `Unknown sheet: ${operation.sheetId}` }
            }
            const maxRows = targetSheet.getMaxRows()
            const maxColumns = targetSheet.getMaxColumns()
            const lastColumn = columnLabel(maxColumns - 1)
            if (operation.op === 'insert_rows' && operation.row > maxRows) {
              return {
                ok: false,
                error:
                  `insert_rows: row=${operation.row} is beyond the sheet grid (${maxRows} rows) — ` +
                  `rows can only be inserted before an existing row (1–${maxRows}). ` +
                  'To add data below the last row, write into the empty rows instead.',
              }
            }
            if (operation.op === 'delete_rows' && operation.row + operation.count - 1 > maxRows) {
              return {
                ok: false,
                error: `delete_rows: rows ${operation.row}–${operation.row + operation.count - 1} extend beyond the sheet grid (${maxRows} rows).`,
              }
            }
            if (operation.op === 'insert_cols' && columnIndex(operation.column) >= maxColumns) {
              return {
                ok: false,
                error:
                  `insert_cols: column ${operation.column} is beyond the sheet grid (last column ${lastColumn}) — ` +
                  `columns can only be inserted before an existing column (A–${lastColumn}). ` +
                  `To add a new column near the right edge, insert before the last column ${lastColumn} ` +
                  '(the current last column shifts right and stays last).',
              }
            }
            if (
              operation.op === 'delete_cols' &&
              columnIndex(operation.column) + operation.count > maxColumns
            ) {
              return {
                ok: false,
                error: `delete_cols: columns ${operation.column} + count=${operation.count} extend beyond the sheet grid (last column ${lastColumn}).`,
              }
            }
            continue
          }
          // add_table_row/col and delete_table_row/col are layout ops, but also
          // need table existence + range validity checks here (fail-closed).
          if (
            operation.op === 'add_table_row' ||
            operation.op === 'add_table_column' ||
            operation.op === 'delete_table_row' ||
            operation.op === 'delete_table_column'
          ) {
            const tableEntry = state.editJournal.tableAdds.find(
              (t) =>
                t.sheetId === operation.sheetId &&
                t.name.toLowerCase() === operation.tableName.toLowerCase(),
            )
            if (!tableEntry) {
              return {
                ok: false,
                error:
                  `Table "${operation.tableName}" does not exist in this session. Only tables created via add_table can be modified — ` +
                  'for tables that came with the file, save and reopen before modifying.',
              }
            }
            const dataRows = tableEntry.area.endRow - tableEntry.area.startRow
            if (operation.op === 'add_table_row') {
              const insertRow = operation.row ?? dataRows + 1
              if (insertRow < 1 || insertRow > dataRows + 1) {
                return {
                  ok: false,
                  error: `add_table_row: row=${insertRow} is out of range (the data area has ${dataRows} rows; valid insert positions are 1–${dataRows + 1}).`,
                }
              }
            }
            if (operation.op === 'delete_table_row') {
              const { row, count = 1 } = operation
              if (row < 1 || row + count - 1 > dataRows) {
                return {
                  ok: false,
                  error: `delete_table_row: row=${row} count=${count} is outside the table data area (${dataRows} rows total).`,
                }
              }
              if (dataRows - count < 1) {
                return {
                  ok: false,
                  error:
                    'delete_table_row: at least 1 data row must remain — cannot delete them all.',
                }
              }
            }
            const tableCols = tableEntry.area.endColumn - tableEntry.area.startColumn + 1
            if (operation.op === 'add_table_column') {
              const insertCol = operation.column ?? tableCols + 1
              if (insertCol < 1 || insertCol > tableCols + 1) {
                return {
                  ok: false,
                  error: `add_table_column: column=${insertCol} is out of range (${tableCols} columns total).`,
                }
              }
              if (
                tableEntry.columnNames.some(
                  (n) => n.toLowerCase() === operation.columnName.toLowerCase(),
                )
              ) {
                return {
                  ok: false,
                  error: `add_table_column: table "${operation.tableName}" already has a column "${operation.columnName}" — column names must be unique.`,
                }
              }
            }
            if (operation.op === 'delete_table_column') {
              const { column, count = 1 } = operation
              if (column < 1 || column + count - 1 > tableCols) {
                return {
                  ok: false,
                  error: `delete_table_column: column=${column} count=${count} is out of range (${tableCols} columns total).`,
                }
              }
              if (tableCols - count < 1) {
                return {
                  ok: false,
                  error:
                    'delete_table_column: at least 1 column must remain — cannot delete them all.',
                }
              }
            }
          }
          continue
        }
        // Quadratic array-criteria formulas would freeze Univer's main-thread
        // engine (distinct-count COUNTIF idioms over 80k+ rows take minutes).
        if (operation.op === 'set_formula') {
          const costError = quadraticFormulaError(
            operation.formula,
            workbook.getSheetBySheetId(operation.sheetId)!.getSheetName(),
            (costSheets ??= lazyFormulaCostSheets(workbook)),
          )
          if (costError) return { ok: false, error: costError }
          if (!state.formulaMode) {
            refSheets ??= streamedRefSheetList(state, workbook)
            collectStreamedFormulaPrecedents(
              operation.formula,
              operation.sheetId,
              refSheets,
              streamedNeeds,
              state.closure.pinned,
            )
            const budgetError = streamedPinBudgetError(state, streamedNeeds)
            if (budgetError) return { ok: false, error: budgetError }
          }
        }
        const target = parseAddress(operation.address)
        // Pivot output is baked into the worksheet (same guard as the cell
        // editor); the AI apply path bypasses the editor so check here.
        if (
          pivotAreas(state, operation.sheetId).some(
            (range) =>
              target.row >= range.startRow &&
              target.row <= range.endRow &&
              target.column >= range.startColumn &&
              target.column <= range.endColumn,
          )
        ) {
          return {
            ok: false,
            error:
              `${operation.address} is inside a pivot table output region; those cells are read-only. ` +
              'If the source data changed, recompute with refresh_pivot; for a new pivot analysis, build one in a blank area with add_pivot.',
          }
        }
        if (!lazyCellEditable(state, operation.sheetId, target.row, target.column)) {
          return { ok: false, error: 'That cell is still streaming in — try again in a moment.' }
        }
      }
      const plan = buildLazyChangePlan(batch, reader, (id) => {
        const sheet = workbook.getSheetBySheetId(id)
        if (!sheet) throw new Error(`Unknown sheet: ${id}`)
        return sheet.getSheetName()
      })
      ctx.lazyPreviewRef.current = { sessionId: state.file.sessionId, sheetId, plan }
      // All plans auto-apply (undo covers them); the caller awaits `applied`
      // so a failed apply is reported instead of silently claimed as done.
      return { ok: true, plan, applied: ctx.autoApplySafePlan(plan) }
    } catch (error: unknown) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unable to create a preview.',
      }
    }
  }
  try {
    const snapshot = ctx.adapterRef.current.getSnapshot()
    const demoSheets = demoFormulaCostSheets(snapshot.sheets)
    // convert_to_values freezes each formula cell to its COMPUTED value,
    // which only the live grid knows (the demo snapshot stores what was
    // written, not what formulas evaluate to) — pre-expand it into plain
    // set_cell writes against the grid here. Same-batch formula writes into
    // the convert range would be invisible to that read; reject the mix
    // (the lazy path enforces this inside expandToPrimitiveOps).
    const convertBatchError = convertToValuesBatchError(operations)
    if (convertBatchError) return { ok: false, error: convertBatchError }
    const demoWorkbook = ctx.univerRef.current?.univerAPI.getActiveWorkbook()
    const prepared: WorkbookOperation[] = []
    for (const operation of operations) {
      if (operation.op !== 'convert_to_values') {
        prepared.push(operation)
        continue
      }
      const bounds = parseRange(operation.range)
      if (rangeCellCount(bounds) > MAX_EXPANDED_CELL_OPS) {
        return {
          ok: false,
          error: `convert_to_values on an in-memory workbook is limited to ${MAX_EXPANDED_CELL_OPS} cells per operation (imported xlsx files allow up to 200,000).`,
        }
      }
      const snapshotSheet = snapshot.sheets.find((sheet) => sheet.id === operation.sheetId)
      if (!snapshotSheet) {
        return { ok: false, error: `Unknown sheet: ${operation.sheetId}` }
      }
      const gridSheet = demoWorkbook?.getSheetBySheetId(operation.sheetId)
      for (let row = bounds.startRow; row <= bounds.endRow; row += 1) {
        for (let column = bounds.startColumn; column <= bounds.endColumn; column += 1) {
          const address = formatAddress(row, column)
          if (!snapshotSheet.cells[address]?.formula) continue
          const raw = gridSheet?.getRange(address).getValue()
          const value =
            typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean'
              ? raw
              : null
          prepared.push({ op: 'set_cell', sheetId: operation.sheetId, address, value })
        }
      }
    }
    if (prepared.length === 0) {
      return {
        ok: false,
        error: 'The convert_to_values range contains no formula cells — nothing to convert.',
      }
    }
    for (const formulaOp of formulaOperations(prepared)) {
      const hostName = snapshot.sheets.find((sheet) => sheet.id === formulaOp.sheetId)?.name ?? ''
      const costError = quadraticFormulaError(formulaOp.formula, hostName, demoSheets)
      if (costError) return { ok: false, error: costError }
    }
    // fill_range sources live in cells, not in the batch, so the generator
    // above never sees them — cost their formulas here (the demo adapter
    // caps fills at 2000 cells, but 2000 copies of a big-range scan would
    // still freeze the engine).
    for (const operation of prepared) {
      if (operation.op !== 'fill_range') continue
      const sourceSheet = snapshot.sheets.find(
        (sheet) => sheet.id === (operation.sourceSheetId ?? operation.sheetId),
      )
      if (!sourceSheet) continue
      const sourceBounds = parseRange(operation.source)
      const targetBounds = parseRange(operation.target)
      const copies = rangeCellCount(targetBounds) / rangeCellCount(sourceBounds)
      const hostName = snapshot.sheets.find((sheet) => sheet.id === operation.sheetId)?.name ?? ''
      for (const [address, cell] of Object.entries(sourceSheet.cells)) {
        if (!cell.formula) continue
        const position = parseAddress(address)
        if (
          position.row < sourceBounds.startRow ||
          position.row > sourceBounds.endRow ||
          position.column < sourceBounds.startColumn ||
          position.column > sourceBounds.endColumn
        ) {
          continue
        }
        const costError = fillFormulaCostError(
          cell.formula,
          copies,
          targetBounds.endRow - sourceBounds.endRow,
          targetBounds.endColumn - sourceBounds.endColumn,
          hostName,
          demoSheets,
        )
        if (costError) return { ok: false, error: costError }
      }
    }
    const plan = ctx.adapterRef.current.plan({
      dslVersion: 1,
      transactionId: `agent-${crypto.randomUUID()}`,
      baseRevision: snapshot.revision,
      summary,
      operations: prepared,
    })
    // All plans auto-apply (undo covers them); on failure the preview
    // card stays up so the user can Apply manually.
    return { ok: true, plan, applied: ctx.autoApplySafePlan(plan) }
  } catch (error: unknown) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : 'Unable to create a preview.',
    }
  }
}

export { lazyGateError, lazyGateFailure, editPivotTarget } from './plan-operations/gates'
export {
  streamedRefSheetList,
  collectStreamedFormulaPrecedents,
  carryCopyFormulasPlan,
  streamedPinBudgetError,
} from './plan-operations/streamed-refs'
export type { StreamedRefSheet } from './plan-operations/streamed-refs'
