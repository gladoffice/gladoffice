// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/** Range-level convert-to-values, find/replace and sort ops (op-executor.ts). */
import type { ICellData } from '@univerjs/core'
import { parseRange, formatAddress } from '@gladoffice/xlsx-gateway/domain/cell-address'
import { computeSortedRowOrder } from '@gladoffice/xlsx-gateway/domain/sort-range'
import { sortKeyOffsets, sortKeys } from '@gladoffice/xlsx-gateway/domain/sort-keys'
import { replaceOccurrences } from '@gladoffice/xlsx-gateway/domain/workbook-dsl'
import { changesStructure } from '../edit-journal'
import { indexedFormulaText } from '../formula-view'
import { typedCellAt } from '../text-to-columns'
import { applyRangeInLoadedChunks } from '../univer-sync'
import type { PlannedOp, OpRun } from './types'
import { awaitFormulaResults, guardedChunk, richCellText } from './range-chunks'

export async function executeConvertToValues(
  op: Extract<PlannedOp, { op: 'convert_to_values' }>,
  run: OpRun,
): Promise<void> {
  const { ctx, sheetById } = run
  const { runtime, state, lazyWorkbookRef, setMessage } = ctx
  // Freeze formulas into their computed values, chunk by chunk. The
  // write is a sparse object matrix (absolute row/column keys) with
  // only the formula cells, one command per chunk — non-formula
  // cells, including rich text, are never touched.
  const targetSheet = sheetById(op.sheetId)
  // Value mode keeps file formulas in the harvested index, not the grid;
  // after a row or column shift that index no longer matches the grid.
  const lazy = lazyWorkbookRef.current
  const fileFormulasOutsideGrid = lazy !== null && !lazy.formulaMode
  if (
    fileFormulasOutsideGrid &&
    changesStructure(lazy.editJournal.structuralOps.get(op.sheetId)) &&
    (lazy.formulaText.get(op.sheetId)?.size ?? 0) > 0
  ) {
    throw new Error(
      `convert_to_values on "${targetSheet.getSheetName()}": rows or columns were inserted or ` +
        'deleted on this sheet this session, so its file formulas cannot be located while the ' +
        'workbook is loaded with cached values. Ask the user to save and reopen it, then retry.',
    )
  }
  await awaitFormulaResults(state, targetSheet, parseRange(op.range))
  run.assertCurrent()
  await applyRangeInLoadedChunks(
    runtime,
    lazyWorkbookRef,
    targetSheet,
    parseRange(op.range),
    guardedChunk(run, (chunk) => {
      const chunkRange = targetSheet.getRange(
        chunk.startRow,
        chunk.startColumn,
        chunk.endRow - chunk.startRow + 1,
        chunk.endColumn - chunk.startColumn + 1,
      )
      // Raw model values: getValues() reads the view model, where the
      // numfmt interceptor rewrote formatted results into display
      // strings — freezing those would turn dates/percentages into
      // text (the cell keeps its number format, so the raw value
      // still renders identically). Formulas the engine cannot
      // compute still SHOW the file's cached result via a
      // display-only interceptor while the model holds an error —
      // freezing that error would lose the visible value, so those
      // fall back to the display text.
      const rawCells = chunkRange.getCellDatas()
      const displays = chunkRange.getValues() as (string | number | boolean | null)[][]
      const formulas = chunkRange.getFormulas()
      const updates: Record<
        number,
        Record<number, { v: string | number | boolean | null; t?: number; f: null; si: null }>
      > = {}
      let touched = 0
      for (let row = chunk.startRow; row <= chunk.endRow; row += 1) {
        for (let column = chunk.startColumn; column <= chunk.endColumn; column += 1) {
          if (
            !formulas[row - chunk.startRow]?.[column - chunk.startColumn] &&
            !(fileFormulasOutsideGrid && indexedFormulaText(lazy, op.sheetId, row, column))
          )
            continue
          const raw = rawCells[row - chunk.startRow]?.[column - chunk.startColumn]
          const display = displays[row - chunk.startRow]?.[column - chunk.startColumn] ?? null
          let value = (raw?.v as string | number | boolean | null | undefined) ?? null
          let keepType = true
          const engineError = typeof value === 'string' && value.startsWith('#')
          if ((value === null || engineError) && display !== null && display !== value) {
            value = display
            keepType = false
          }
          ;(updates[row] ??= {})[column] = {
            v: value,
            f: null,
            si: null,
            ...(keepType && raw?.t != null ? { t: raw.t } : {}),
          }
          touched += 1
        }
      }
      if (touched > 0) chunkRange.setValues(updates)
    }),
    setMessage,
  )
}

export async function executeFindReplace(
  op: Extract<PlannedOp, { op: 'find_replace' }>,
  run: OpRun,
): Promise<void> {
  const { ctx, sheetById } = run
  const { runtime, state, lazyWorkbookRef, setMessage } = ctx
  const date1904 = state.file.date1904 === true
  // Range-level replace (>MAX_EXPANDED_CELL_OPS cells): scan loaded
  // chunks and rewrite only the matching text cells with a sparse
  // object-matrix write (one command per chunk). Formula cells and
  // non-string values are skipped, matching the per-cell path.
  const targetSheet = sheetById(op.sheetId)
  const matchCase = op.matchCase ?? false
  const needle = matchCase ? op.find : op.find.toLowerCase()
  // Spaces trimmed, line breaks kept — same convention as the find
  // dialog (lazy-find.ts) so chunk replaces agree with per-cell ones.
  const trimSpaces = (s: string): string => s.replace(/^ +/g, '').replace(/ +$/g, '')
  await applyRangeInLoadedChunks(
    runtime,
    lazyWorkbookRef,
    targetSheet,
    parseRange(op.range),
    guardedChunk(run, (chunk) => {
      const chunkRange = targetSheet.getRange(
        chunk.startRow,
        chunk.startColumn,
        chunk.endRow - chunk.startRow + 1,
        chunk.endColumn - chunk.startColumn + 1,
      )
      // Raw model values: the view model shows formatted numbers and
      // dates as strings, so matching on it would overwrite them with
      // replacement text (type corruption). Mirrors the per-cell path.
      // Rich-text cells have no plain v — degrade them to display
      // text, like copy_range, so they still participate.
      const rawCells = chunkRange.getCellDatas()
      const formulas = chunkRange.getFormulas()
      const updates: Record<number, Record<number, ICellData>> = {}
      let touched = 0
      for (let row = chunk.startRow; row <= chunk.endRow; row += 1) {
        for (let column = chunk.startColumn; column <= chunk.endColumn; column += 1) {
          if (formulas[row - chunk.startRow]?.[column - chunk.startColumn]) continue
          const raw = rawCells[row - chunk.startRow]?.[column - chunk.startColumn]
          const isRich = raw?.p != null && raw?.v == null
          // rich cells materialize no v anywhere (display included) —
          // their text lives in the p dataStream
          const value = raw?.v ?? (isRich ? richCellText(raw) : null)
          if (typeof value !== 'string') continue
          const haystack = matchCase ? value : value.toLowerCase()
          let next: string | null = null
          if (op.wholeCell) {
            if (trimSpaces(haystack) === needle.trim()) next = op.replace
          } else if (haystack.includes(needle)) {
            next = replaceOccurrences(value, op.find, op.replace, matchCase)
          }
          if (next === null || next === value) continue
          // rich-text matches must clear the document, or setValues
          // merges and the old rich text keeps rendering
          ;(updates[row] ??= {})[column] = {
            ...typedCellAt(targetSheet, row, column, next, date1904),
            f: null,
            si: null,
            ...(isRich && { p: null }),
          }
          touched += 1
        }
      }
      if (touched > 0) chunkRange.setValues(updates)
    }),
    setMessage,
    // Replacing text in value cells never involves formulas.
    { neighborColumns: false },
  )
}

export async function executeSortRange(
  op: Extract<PlannedOp, { op: 'sort_range' }>,
  run: OpRun,
): Promise<void> {
  const { ctx, sheetById } = run
  const { runtime, lazyWorkbookRef, setMessage } = ctx
  // Range-level sort (>MAX_EXPANDED_CELL_OPS cells). Pass 1 loads
  // every chunk and copies the raw cell payloads out (formulas reject
  // loud — moving formula text re-targets relative references); the
  // row order comes from the same comparator as the per-cell path;
  // pass 2 reloads each chunk and rewrites the moved rows, carrying
  // each value's own t (forced-text cells must not re-infer as
  // numbers). Values move, formats stay, like the per-cell path — the
  // value-only write keeps the target cell's existing style.
  const targetSheet = sheetById(op.sheetId)
  const bounds = parseRange(op.range)
  const sortWidth = bounds.endColumn - bounds.startColumn + 1
  const sortHeight = bounds.endRow - bounds.startRow + 1
  const headerRows = (op.hasHeader ?? false) ? 1 : 0
  type SortCell = {
    v: string | number | boolean | null
    t: number | null
    rich: boolean
  }
  const sortCells: SortCell[][] = Array.from({ length: sortHeight }, () =>
    Array.from({ length: sortWidth }, (): SortCell => ({ v: null, t: null, rich: false })),
  )
  await applyRangeInLoadedChunks(
    runtime,
    lazyWorkbookRef,
    targetSheet,
    bounds,
    guardedChunk(
      run,
      (chunk) => {
        const chunkRange = targetSheet.getRange(
          chunk.startRow,
          chunk.startColumn,
          chunk.endRow - chunk.startRow + 1,
          chunk.endColumn - chunk.startColumn + 1,
        )
        const rawCells = chunkRange.getCellDatas()
        const formulas = chunkRange.getFormulas()
        for (let row = chunk.startRow; row <= chunk.endRow; row += 1) {
          for (let column = chunk.startColumn; column <= chunk.endColumn; column += 1) {
            // Header cells never move, so a formula there is fine —
            // the per-cell path only reads from the first data row too.
            const isHeader = row < bounds.startRow + headerRows
            if (!isHeader && formulas[row - chunk.startRow]?.[column - chunk.startColumn]) {
              throw new Error(
                `The sort range contains a formula at ${formatAddress(row, column)} — ` +
                  'sorting would silently re-target its references. Sort values only, ' +
                  'or convert formulas to values first.',
              )
            }
            const raw = rawCells[row - chunk.startRow]?.[column - chunk.startColumn]
            // rich cells materialize no v anywhere — degrade to their
            // dataStream text, like copy_range / find_replace
            const isRich = raw?.p != null && raw?.v == null
            sortCells[row - bounds.startRow]![column - bounds.startColumn] = {
              v:
                (raw?.v as string | number | boolean | null | undefined) ??
                (isRich ? richCellText(raw) : null) ??
                null,
              t: isRich ? null : (raw?.t ?? null),
              rich: isRich,
            }
          }
        }
      },
      false,
    ),
    setMessage,
    // Sorting only moves plain values; formulas are rejected above.
    { neighborColumns: false },
  )
  const dataRows = sortCells.slice(headerRows)
  const [primary, ...thenBy] = sortKeyOffsets(sortKeys(op), bounds.startColumn)
  const order = computeSortedRowOrder(
    dataRows.map((row) => row.map((cell) => cell.v)),
    primary!.offset,
    primary!.ascending,
    thenBy,
  )
  const movedRows = order
    .map((sourceIndex, target) => ({ sourceIndex, target }))
    .filter((entry) => entry.sourceIndex !== entry.target)
  if (movedRows.length > 0) {
    await applyRangeInLoadedChunks(
      runtime,
      lazyWorkbookRef,
      targetSheet,
      bounds,
      guardedChunk(run, (chunk) => {
        const updates: Record<
          number,
          Record<
            number,
            {
              v: string | number | boolean | null
              f: null
              si: null
              t: number | null
              p?: null
            }
          >
        > = {}
        let touched = 0
        for (const { sourceIndex, target } of movedRows) {
          const row = bounds.startRow + headerRows + target
          if (row < chunk.startRow || row > chunk.endRow) continue
          const sourceRow = dataRows[sourceIndex]
          const targetRow = dataRows[target]
          if (!sourceRow || !targetRow) continue
          const startColumn = Math.max(chunk.startColumn, bounds.startColumn)
          const endColumn = Math.min(chunk.endColumn, bounds.endColumn)
          for (let column = startColumn; column <= endColumn; column += 1) {
            const offset = column - bounds.startColumn
            const sourceCell = sourceRow[offset]
            const targetCell = targetRow[offset]
            if (!sourceCell || !targetCell) continue
            ;(updates[row] ??= {})[column] = {
              v: sourceCell.v,
              f: null,
              si: null,
              // Always written: the sparse patch merges into the
              // target, so an omitted t would leave the target's old
              // type on the moved value (a number landing on a
              // forced-text cell would keep t=text).
              t: sourceCell.t,
              // targets that held rich text must clear the document,
              // or setValues merges and the old rich text keeps
              // rendering
              ...(targetCell.rich ? { p: null } : {}),
            }
            touched += 1
          }
        }
        if (touched > 0) {
          targetSheet
            .getRange(
              chunk.startRow,
              chunk.startColumn,
              chunk.endRow - chunk.startRow + 1,
              chunk.endColumn - chunk.startColumn + 1,
            )
            .setValues(updates)
        }
      }),
      setMessage,
      { neighborColumns: false },
    )
  }
}
