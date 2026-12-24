// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Range-level clear and fill ops (op-executor.ts). */
import {
  parseRange,
  formatAddress,
  columnIndex,
} from '@gladoffice/xlsx-gateway/domain/cell-address'
import { offsetFormulaRefs } from '@gladoffice/xlsx-gateway/domain/formula-shift'
import { pushBulkFillUndo } from '../bulk-fill-undo'
import {
  journalCellContentAt,
  plainCellValue,
  recordBulkConstantFill,
  journalSize,
  removeBulkConstantFill,
  restoreJournalCells,
} from '../edit-journal'
import { indexedFormulaText } from '../formula-view'
import { journalSuppression } from '../univer-state'
import {
  applyRangeInLoadedChunks,
  applyJournalOverlay,
  loadVisibleRange,
  pushVisualUndo,
} from '../univer-sync'
import type { PlannedOp, OpRun } from './types'
import { guardedChunk, richCellText } from './range-chunks'

export async function executeClearRange(
  op: Extract<PlannedOp, { op: 'clear_range' }>,
  run: OpRun,
): Promise<void> {
  const { ctx, sheetById } = run
  const { runtime, lazyWorkbookRef, setMessage } = ctx
  // Range-level clear (>2000 cells). On streamed workbooks each chunk
  // is loaded first so the clear lands on real cells and the edit
  // journal records it; preloaded workbooks clear in one command.
  const targetSheet = sheetById(op.sheetId)
  await applyRangeInLoadedChunks(
    runtime,
    lazyWorkbookRef,
    targetSheet,
    parseRange(op.range),
    guardedChunk(run, (chunk) => {
      targetSheet
        .getRange(
          chunk.startRow,
          chunk.startColumn,
          chunk.endRow - chunk.startRow + 1,
          chunk.endColumn - chunk.startColumn + 1,
        )
        .clearContent()
    }),
    setMessage,
    // Clearing writes no formulas; neighbor columns are irrelevant.
    { neighborColumns: false },
  )
}

export async function executeFillRange(
  op: Extract<PlannedOp, { op: 'fill_range' }>,
  run: OpRun,
): Promise<void> {
  const { ctx, sheetById, plannedCellContents } = run
  const { runtime, lazyWorkbookRef, setMessage, setPendingEdits } = ctx
  // Fill/copy: tile the source block across the target with bulk
  // setValues (chunked on streamed workbooks). Relative formula
  // references shift per copy, exactly like Excel's fill handle;
  // validation (geometry, source loaded, cost) ran at propose time.
  const targetSheet = sheetById(op.sheetId)
  const sourceSheet = sheetById(op.sourceSheetId ?? op.sheetId)
  const src = parseRange(op.source)
  const dst = parseRange(op.target)
  const sourceRows = src.endRow - src.startRow + 1
  const sourceColumns = src.endColumn - src.startColumn + 1
  type FillSourceCell = {
    value: string | number | boolean | null
    formula: string | null
    t: number | null
    s: Record<string, unknown> | null
  }
  // Source contents are captured up front: chunk loading evicts the
  // current window, so later reads from the grid could see blanks.
  const lazyState = lazyWorkbookRef.current
  const sourceSheetId = op.sourceSheetId ?? op.sheetId
  // Raw model values and resolved styles, like copy_range: the view
  // model's getValue() returns display text for dates/formatted
  // numbers, and style-pool id strings save without their format.
  const fillStyles = runtime.univerAPI.getActiveWorkbook()?.getWorkbook().getStyles()
  const sourceCells: FillSourceCell[][] = []
  for (let row = 0; row < sourceRows; row += 1) {
    const rowCells: FillSourceCell[] = []
    for (let column = 0; column < sourceColumns; column += 1) {
      const sourceRow = src.startRow + row
      const sourceColumn = src.startColumn + column
      const cell = sourceSheet.getRange(formatAddress(sourceRow, sourceColumn))
      const plannedCell = plannedCellContents.get(`${sourceSheetId}:${sourceRow}:${sourceColumn}`)
      const journalCell = lazyState
        ? journalCellContentAt(lazyState.editJournal, sourceSheetId, sourceRow, sourceColumn)
        : { found: false as const }
      const raw = cell.getCellDatas()[0]?.[0]
      // Value mode keeps file formulas out of the grid: filling would repeat
      // the cached result. copy_range recovers them from the index.
      if (
        lazyState &&
        !lazyState.formulaMode &&
        plannedCell === undefined &&
        !journalCell.found &&
        !cell.getFormula() &&
        indexedFormulaText(lazyState, sourceSheetId, sourceRow, sourceColumn)
      ) {
        throw new Error(
          `fill_range: source cell ${formatAddress(sourceRow, sourceColumn)} holds a file formula ` +
            'that fill_range cannot read while the workbook is loaded with cached values — use ' +
            'copy_range from the source to each target block instead, which carries the formula.',
        )
      }
      const style = raw?.s ? (fillStyles?.getStyleByCell(raw) ?? null) : null
      rowCells.push({
        value:
          plannedCell !== undefined
            ? plannedCell.value
            : journalCell.found
              ? journalCell.value
              : ((plainCellValue(raw?.v, raw?.t) ??
                  cell.getValue() ??
                  richCellText(raw) ??
                  null) as FillSourceCell['value']),
        formula:
          plannedCell !== undefined
            ? plannedCell.formula
            : journalCell.found
              ? journalCell.formula
              : cell.getFormula() || null,
        // Overlays supply value/formula (grid may lag the journal),
        // but the resident grid cell still holds the latest applied
        // style — session-formatted sources must not go out bare.
        t: raw?.t ?? null,
        s: style ? (style as Record<string, unknown>) : null,
      })
    }
    sourceCells.push(rowCells)
  }
  type FillMatrixCell = {
    v: string | number | boolean | null
    f: string | null
    si: null
    t?: number
    s?: Record<string, unknown>
  }
  // Constant fills skip neighbor-column loads entirely: a target in a
  // freshly inserted column is then journal-owned and applies without
  // waiting for background indexing. Formula fills still need real
  // neighbor values to compute against.
  const fillWritesFormulas = sourceCells.some((row) => row.some((cell) => cell.formula !== null))
  // The journal fast path records a bare value — a styled source
  // (e.g. a date) would save without its number format, showing raw
  // serials. Those fills take the chunked path, which carries t/s.
  const fillCarriesStyle = sourceCells[0]?.[0]?.s != null
  if (
    lazyState &&
    !fillWritesFormulas &&
    !fillCarriesStyle &&
    sourceRows === 1 &&
    sourceColumns === 1
  ) {
    const { fill, purgedCells } = recordBulkConstantFill(lazyState.editJournal, {
      sheetId: op.sheetId,
      startRow: dst.startRow,
      endRow: dst.endRow,
      startColumn: dst.startColumn,
      endColumn: dst.endColumn,
      value: sourceCells[0]?.[0]?.value ?? null,
    })
    const targetIsInsertedThisSession =
      run.plannedOps.some((plannedOp) => {
        if (plannedOp.op !== 'insert_cols' || plannedOp.sheetId !== op.sheetId) return false
        const index = columnIndex(plannedOp.column)
        return dst.startColumn >= index && dst.endColumn < index + plannedOp.count
      }) ||
      (lazyState.editJournal.structuralOps.get(op.sheetId) ?? []).some(
        (structuralOp) =>
          structuralOp.kind === 'insert-cols' &&
          dst.startColumn >= structuralOp.index &&
          dst.endColumn < structuralOp.index + structuralOp.count,
      )
    const refresh = (direction: 'apply' | 'undo' = 'apply') => {
      const current = lazyWorkbookRef.current
      if (!current) return
      const what = `${op.sheetId} ${op.target} ${direction === 'undo' ? 'fill undone' : 'filled'}`
      setPendingEdits(journalSize(current.editJournal), what)
      const active = runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()
      if (active?.getSheetId() !== op.sheetId) return
      if (targetIsInsertedThisSession) {
        // The inserted column has no underlying file cells to restore.
        // Update only the resident intersection; evicting the whole
        // viewport made unrelated A:J data flash blank while a CT fill
        // reloaded asynchronously.
        const loaded = current.loadedRanges.get(op.sheetId)
        if (!loaded) return
        const startRow = Math.max(loaded.startRow, fill.startRow)
        const endRow = Math.min(loaded.endRow, fill.endRow)
        const startColumn = Math.max(loaded.startColumn, fill.startColumn)
        const endColumn = Math.min(loaded.endColumn, fill.endColumn)
        if (startRow > endRow || startColumn > endColumn) return
        const value = direction === 'undo' ? null : fill.value
        const matrix = Array.from({ length: endRow - startRow + 1 }, () =>
          Array.from({ length: endColumn - startColumn + 1 }, () => ({
            v: value,
            f: null,
            si: null,
          })),
        )
        journalSuppression.active = true
        try {
          active
            .getRange(startRow, startColumn, endRow - startRow + 1, endColumn - startColumn + 1)
            .setValues(matrix)
          // Undo may have reinstated purged pre-fill entries (a
          // clear, a copy — possibly formulas or rich text); replay
          // them with the same overlay full reloads use.
          if (direction === 'undo') {
            applyJournalOverlay(active, current.editJournal, {
              startRow,
              endRow,
              startColumn,
              endColumn,
            })
          }
        } finally {
          journalSuppression.active = false
        }
        return
      }
      current.loadedRanges.delete(op.sheetId)
      void loadVisibleRange(runtime, lazyWorkbookRef, active, setMessage)
    }
    if (targetIsInsertedThisSession) {
      pushBulkFillUndo(
        runtime,
        fill,
        purgedCells,
        ({ fill: carriedFill, purgedCells: carriedPurged, direction }) => {
          const current = lazyWorkbookRef.current
          if (!current) return false
          if (direction === 'undo') {
            removeBulkConstantFill(current.editJournal, carriedFill)
            restoreJournalCells(current.editJournal, carriedFill.sheetId, carriedPurged)
          } else {
            recordBulkConstantFill(current.editJournal, carriedFill)
          }
          refresh(direction === 'undo' ? 'undo' : 'apply')
          return true
        },
      )
    } else {
      // Existing columns need their prior values to undo: an in-session
      // closure.
      pushVisualUndo(runtime, {
        undo: () => {
          removeBulkConstantFill(lazyState.editJournal, fill)
          restoreJournalCells(lazyState.editJournal, fill.sheetId, purgedCells)
          refresh('undo')
        },
        redo: () => {
          recordBulkConstantFill(lazyState.editJournal, fill)
          refresh()
        },
      })
    }
    ctx.queueChartDataSync(op.sheetId, dst)
    refresh()
    run.markApplied()
    return
  }
  await applyRangeInLoadedChunks(
    runtime,
    lazyWorkbookRef,
    targetSheet,
    dst,
    guardedChunk(run, (chunk) => {
      const matrix: FillMatrixCell[][] = []
      for (let row = chunk.startRow; row <= chunk.endRow; row += 1) {
        const matrixRow: FillMatrixCell[] = []
        for (let column = chunk.startColumn; column <= chunk.endColumn; column += 1) {
          const sourceRowOffset = (row - dst.startRow) % sourceRows
          const sourceColumnOffset = (column - dst.startColumn) % sourceColumns
          const source = sourceCells[sourceRowOffset]?.[sourceColumnOffset]
          if (source?.formula) {
            const rowDelta = row - (src.startRow + sourceRowOffset)
            const columnDelta = column - (src.startColumn + sourceColumnOffset)
            matrixRow.push({
              v: null,
              f: offsetFormulaRefs(source.formula, rowDelta, columnDelta),
              si: null,
              ...(source.s ? { s: source.s } : {}),
            })
          } else {
            matrixRow.push({
              v: source?.value ?? null,
              f: null,
              si: null,
              ...(source?.t != null ? { t: source.t } : {}),
              ...(source?.s ? { s: source.s } : {}),
            })
          }
        }
        matrix.push(matrixRow)
      }
      targetSheet
        .getRange(
          chunk.startRow,
          chunk.startColumn,
          chunk.endRow - chunk.startRow + 1,
          chunk.endColumn - chunk.startColumn + 1,
        )
        .setValues(matrix)
    }),
    setMessage,
    { neighborColumns: fillWritesFormulas },
  )
}
