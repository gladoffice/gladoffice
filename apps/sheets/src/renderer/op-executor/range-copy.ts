// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** The range-level copy op (op-executor.ts). */
import type { IStyleData } from '@univerjs/core'
import { formatAddress, parseRange } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { offsetFormulaRefs } from '@gladoffice/xlsx-gateway/domain/formula-shift'
import {
  copyTargetBounds,
  filteredCopySourceRows,
  matchableCellText,
  copySourceOffset,
} from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { copiedRule, type Rule } from '@gladoffice/xlsx-gateway/glad/move-references'
import { moveOf } from '@gladoffice/xlsx-gateway/glad/sheet-positions'
import { ruleMutations } from '../line-moves'
import { rangeMutations } from './range-move'
import { formulaCheck } from '../formula-cost'
import { indexedFormulaText } from '../formula-view'
import { carryCopyFormulasPlan } from '../plan-operations'
import { replaceRangeStyles } from '../style-replay-undo'
import {
  readCopySourceDirect,
  applyRangeInLoadedChunks,
  pinStreamedPrecedents,
} from '../univer-sync'
import type { UniverWorksheet } from '../univer-state'
import type { PlannedOp, OpRun } from './types'
import { awaitFormulaResults, guardedChunk, richCellText, pastedFormulaValue } from './range-chunks'

function sessionFormulaResult(
  sheet: UniverWorksheet,
  row: number,
  column: number,
): { v: string | number | boolean | null; t: number | null } {
  const raw = sheet.getRange(row, column, 1, 1).getCellDatas()[0]?.[0]
  if (raw?.f && raw.v != null)
    return { v: raw.v as string | number | boolean, t: (raw.t as number | undefined) ?? null }
  throw new Error(
    `copy_range with paste "values": the formula in ${formatAddress(row, column)} has no ` +
      'computed result in the grid yet — read the cell to let it calculate, then retry the copy.',
  )
}

export async function executeCopyRange(
  op: Extract<PlannedOp, { op: 'copy_range' }>,
  run: OpRun,
): Promise<void> {
  const { ctx, workbook, sheetById, notices } = run
  const { runtime, state, lazyWorkbookRef, setMessage } = ctx
  // Copy one block once: the source is read chunk by chunk (loading
  // streamed regions first, so cached file values are real), then the
  // target is written the same way. Relative formula references shift
  // by the block offset, exactly like Excel paste; geometry/overlap
  // were validated at propose time, so read-then-write is safe.
  const targetSheet = sheetById(op.sheetId)
  const sourceSheet = sheetById(op.sourceSheetId ?? op.sheetId)
  const src = parseRange(op.source)
  const dst = copyTargetBounds(op)
  // Paste Special: 'values' and 'formats' never write formulas.
  const paste = op.paste ?? 'all'
  const pastesContent = paste !== 'formats'
  const pastesFormulas = paste === 'all' || paste === 'formulas'
  const pastesFormats = paste === 'all' || paste === 'formats'
  const rowDelta = dst.startRow - src.startRow
  const columnDelta = dst.startColumn - src.startColumn
  // v/t/s come from the raw cell model: getValues() reads the view
  // model, where the numfmt interceptor has already replaced dates
  // and formatted numbers with their display strings — copying that
  // turns a date serial into text. The display string is still kept,
  // but only for filter matching (its long-standing semantics).
  type CopyCell = {
    v: string | number | boolean | null
    t: number | null
    s: Record<string, unknown> | null
    display: string | number | boolean | null
    f: string | null
  }
  // Styles resolve to objects up front: the edit journal ignores
  // style-pool id strings, so ids would save without their number
  // format.
  const workbookStyles = runtime.univerAPI.getActiveWorkbook()?.getWorkbook().getStyles()
  const sourceCells: CopyCell[][] = []
  // Streamed unfiltered copies read the sidecar payload directly —
  // installing every source chunk into the grid and reading it back
  // dominated bulk-copy time and transient memory. Filter matching
  // needs the grid's display text, so filtered copies keep the grid
  // path; so does full-load mode (already resident, no load cost).
  if (paste === 'values') await awaitFormulaResults(state, sourceSheet, src)
  const directSource =
    op.filterColumn === undefined && lazyWorkbookRef.current && !lazyWorkbookRef.current.formulaMode
      ? await readCopySourceDirect(lazyWorkbookRef, op.sourceSheetId ?? op.sheetId, src, setMessage)
      : null
  if (directSource) {
    for (let row = 0; row < directSource.length; row += 1) {
      const rowIn = directSource[row]
      if (!rowIn) continue
      sourceCells[row] = rowIn.map((cell, column) => {
        // The sidecar holds a formula typed this session without its result;
        // only the grid has computed it.
        const result =
          paste === 'values' && cell.f
            ? sessionFormulaResult(sourceSheet, src.startRow + row, src.startColumn + column)
            : cell
        return { v: result.v, t: result.t, s: cell.s, display: result.v, f: cell.f }
      })
    }
  }
  if (!directSource)
    await applyRangeInLoadedChunks(
      runtime,
      lazyWorkbookRef,
      sourceSheet,
      src,
      guardedChunk(
        run,
        (chunk) => {
          const chunkRange = sourceSheet.getRange(
            chunk.startRow,
            chunk.startColumn,
            chunk.endRow - chunk.startRow + 1,
            chunk.endColumn - chunk.startColumn + 1,
          )
          const values = chunkRange.getValues() as (string | number | boolean | null)[][]
          const rawCells = chunkRange.getCellDatas()
          const formulas = chunkRange.getFormulas()
          for (let row = chunk.startRow; row <= chunk.endRow; row += 1) {
            const rowCells: CopyCell[] = []
            for (let column = chunk.startColumn; column <= chunk.endColumn; column += 1) {
              const display = values[row - chunk.startRow]?.[column - chunk.startColumn] ?? null
              const raw = rawCells[row - chunk.startRow]?.[column - chunk.startColumn]
              const style = raw?.s ? (workbookStyles?.getStyleByCell(raw) ?? null) : null
              rowCells.push({
                // rich-text cells have no plain v anywhere (display
                // included); degrade to their dataStream text
                v: (raw?.v as CopyCell['v']) ?? richCellText(raw) ?? display,
                t: raw?.t ?? null,
                s: style ? (style as Record<string, unknown>) : null,
                display,
                f: formulas[row - chunk.startRow]?.[column - chunk.startColumn] || null,
              })
            }
            sourceCells[row - src.startRow] = rowCells
          }
        },
        false,
      ),
      setMessage,
      // Reading source values/formula text never needs neighbor columns.
      { neighborColumns: false },
    )
  // A filtered copy keeps only the matching source rows, compacted at
  // the target, as static values (per-row formula reference shifts
  // would be irregular under compaction, and extraction wants data).
  const filtered = op.filterColumn !== undefined
  const sourceRows = filteredCopySourceRows(op, (row, column) => {
    const cell = sourceCells[row - src.startRow]?.[column - src.startColumn]
    return matchableCellText(cell?.display ?? cell?.v ?? null)
  })
  if (sourceRows === null) {
    throw new Error(
      `copy_range filter matched no source rows — no ${op.filterColumn} cell in ${op.source} equals ` +
        `${(op.filterValues ?? []).join(', ')} (matching is trimmed and case-insensitive). ` +
        'Read the column to check the actual values.',
    )
  }
  const writeBounds = filtered
    ? { ...dst, endRow: dst.startRow + sourceRows.length - 1 }
    : { ...dst }
  if (filtered && writeBounds.endRow >= targetSheet.getMaxRows()) {
    throw new Error(
      `copy_range filter matched ${sourceRows.length} rows, but the target sheet grid has only ` +
        `${targetSheet.getMaxRows()} rows (the write would reach row ${writeBounds.endRow + 1}) — ` +
        'create the target sheet with enough rows (add_sheet rows) or insert_rows first, then retry.',
    )
  }
  // Streamed (cached-value) mode never installs `f` into the grid; the
  // harvested formula index recovers the source formulas so an
  // unfiltered copy carries them live — their referenced file cells
  // are loaded & pinned into the engine like any streamed formula
  // write. Over the shared session pin budget (or an over-expensive
  // formula, or a failed pin read) the copy falls back to the source
  // cells' current values and says so in the tool result.
  const carriedFormulas = new Map<string, string>()
  const shifted: string[] = []
  // A transposed paste shifts each formula by its own cell's offset, which
  // the streamed precedent pinning below (one block offset) cannot cover.
  if (!filtered && pastesFormulas) {
    const lazy = lazyWorkbookRef.current
    if (lazy && !lazy.formulaMode) {
      const copySourceSheetId = op.sourceSheetId ?? op.sheetId
      for (let row = src.startRow; row <= src.endRow; row += 1) {
        for (let column = src.startColumn; column <= src.endColumn; column += 1) {
          const cell = sourceCells[row - src.startRow]?.[column - src.startColumn]
          if (!cell || cell.f !== null) continue
          // The direct read carries the file's formula text per cell;
          // the grid path recovers it from the harvested index.
          const text = directSource
            ? directSource[row - src.startRow]?.[column - src.startColumn]?.fileFormula
            : indexedFormulaText(lazy, copySourceSheetId, row, column)
          if (text) carriedFormulas.set(`${row}:${column}`, text)
        }
      }
      if (carriedFormulas.size > 0 && op.transpose) {
        notices.push(
          `copy_range ${op.source}: ${carriedFormulas.size} formula cell(s) were copied as their ` +
            'current values — a transposed paste carries only formulas the engine already holds.',
        )
        carriedFormulas.clear()
      }
      if (carriedFormulas.size > 0) {
        const freezeAll = (reason: string): void => {
          notices.push(
            `copy_range ${op.source}: ${carriedFormulas.size} formula cell(s) were ` +
              `copied as their current values — ${reason}.`,
          )
          carriedFormulas.clear()
        }
        const carryPlan = carryCopyFormulasPlan(
          lazy,
          workbook,
          op.sheetId,
          targetSheet.getSheetName(),
          carriedFormulas,
          rowDelta,
          columnDelta,
        )
        if (!carryPlan.ok) {
          freezeAll(carryPlan.reason)
        } else if (
          carryPlan.needs.size > 0 &&
          !(await pinStreamedPrecedents(runtime, lazyWorkbookRef, carryPlan.needs))
        ) {
          freezeAll(
            'the cells they reference could not be loaded right now; ' +
              'retry the copy in a moment to carry them live',
          )
        }
      }
    }
    sourceCells.forEach((cells, row) => {
      cells.forEach((cell, column) => {
        const delta = op.transpose ? column - row : 0
        cell.f = cell.f
          ? offsetFormulaRefs(cell.f, rowDelta + delta, columnDelta - delta)
          : (carriedFormulas.get(`${src.startRow + row}:${src.startColumn + column}`) ?? null)
        if (cell.f) shifted.push(cell.f)
      })
    })
    const reason = formulaCheck(runtime)(op.sheetId, shifted)
    if (reason) throw new Error(reason)
  }
  // Copied formulas need real neighbor values at the target to
  // compute against; value-only copies load just the target columns.
  const copyWritesFormulas = shifted.length > 0
  type PasteCell = {
    v?: string | number | boolean | null
    f?: string | null
    si?: null
    p?: null
    t?: number
    s?: Record<string, unknown> | null
  }
  await applyRangeInLoadedChunks(
    runtime,
    lazyWorkbookRef,
    targetSheet,
    writeBounds,
    guardedChunk(run, (chunk) => {
      const matrix: PasteCell[][] = []
      for (let row = chunk.startRow; row <= chunk.endRow; row += 1) {
        const matrixRow: PasteCell[] = []
        for (let column = chunk.startColumn; column <= chunk.endColumn; column += 1) {
          // A filtered copy compacts its matched rows; any other copy maps
          // the target cell back through the (possibly transposed) offset.
          const offset = filtered
            ? {
                row: (sourceRows[row - dst.startRow] ?? -1) - src.startRow,
                column: column - dst.startColumn,
              }
            : copySourceOffset(op, row - dst.startRow, column - dst.startColumn)
          const cell = offset.row < 0 ? undefined : sourceCells[offset.row]?.[offset.column]
          const style = pastesFormats && cell?.s ? { s: cell.s } : {}
          if (!pastesContent) {
            matrixRow.push(style)
            continue
          }
          if (copyWritesFormulas && cell?.f) {
            matrixRow.push({
              v: null,
              f: cell.f,
              si: null,
              ...(paste === 'all' ? {} : { p: null }),
              ...style,
            })
          } else if (paste === 'values' && cell?.f) {
            matrixRow.push({ ...pastedFormulaValue(cell), f: null, si: null, p: null })
          } else {
            matrixRow.push({
              v: cell?.v ?? null,
              f: null,
              si: null,
              ...(paste === 'all' ? {} : { p: null }),
              ...(cell?.t != null ? { t: cell.t } : {}),
              ...style,
            })
          }
        }
        matrix.push(matrixRow)
      }
      const target = targetSheet.getRange(
        chunk.startRow,
        chunk.startColumn,
        chunk.endRow - chunk.startRow + 1,
        chunk.endColumn - chunk.startColumn + 1,
      )
      // Paste Special › Formats replaces the target's formats and keeps its
      // formulas (the journal records a style reset, then the source's).
      if (paste === 'formats')
        replaceRangeStyles(
          runtime,
          target,
          matrix.map((cells) => cells.map((cell) => (cell.s as IStyleData | null) ?? null)),
        )
      else target.setValues(matrix)
    }),
    setMessage,
    { neighborColumns: copyWritesFormulas },
  )
  if (pastesFormats && !filtered) {
    const source = sourceSheet.getSheetId()
    const same = source === op.sheetId
    const step = (rule: Rule) =>
      copiedRule(rule, { from: src, to: dst, transpose: !!op.transpose }, same)
    const sheet = targetSheet.getSheet()
    const { redos, undos } = ruleMutations(
      runtime.univer.__getInjector(),
      sheet.getUnitId(),
      sheet,
      same
        ? [step]
        : [moveOf({ kind: 'move-range', from: dst, to: dst, toSheet: sheet.getName() }, '')!],
      same ? undefined : { source, step },
      paste === 'all',
    )
    if (redos.length) run.write(() => rangeMutations(run, op.source, op.target)(redos, undos))
  }
}
