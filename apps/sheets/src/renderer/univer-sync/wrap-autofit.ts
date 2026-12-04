// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { type IRange, LifecycleStages } from '@univerjs/core'
import type { WorkbookCellStyle, WorkbookRangeResult, WorkbookFile } from '../../shared/desktop-api'
import { excelRowPitchPx } from '../autofit-line-pitch'
import {
  type WrapMeasureCoverage,
  type LazyWorkbookState,
  type UniverRuntime,
  type UniverWorksheet,
  journalSuppression,
} from '../univer-state'

/// Excel never wraps non-text values: a too-wide number/date renders as a
/// one-line hash fill (####), so a wrap style on a numeric cell must not
/// change the line count or the row height. CLIP approximates that (the hash
/// fill itself is a separate numeric-overflow render feature). Formula cells
/// qualify on their cached numeric value: the engine could in principle
/// recompute one into text (which would then clip a line), but a wrapped
/// two-line number is the common, always-wrong case (prod ¥ amounts).
export function numericWrapOverride(value: unknown, wrapText: boolean | undefined): boolean {
  return typeof value === 'number' && wrapText === true
}

/// Excel ignores shrinkToFit once the cell wraps (the dialog greys it out),
/// and a formula's text is unknown in formula mode until the engine runs.
export function shrinkToFitApplies(
  style: WorkbookCellStyle | undefined,
  text: string,
  formulaPending: boolean,
): style is WorkbookCellStyle {
  return style?.shrinkToFit === true && !style.wrapText && text !== '' && !formulaPending
}

/// Excel renders a manual line break (Alt+Enter) as nothing when the cell
/// does not wrap: the lines join on one display line.
export function joinManualBreaks(value: string): string {
  return value.replace(/\r\n?|\n/g, '')
}

/// Effective wrapText for a cell without its own xf. A customFormat row xf is
/// the COMPLETE default xf for its unstyled cells — the column xf is not
/// consulted (same OOXML semantics the sidecar's row styleIndex guard
/// encodes) — otherwise the column xf applies.
export function inheritedWrapLookup(
  styles: readonly WorkbookCellStyle[],
  rows: WorkbookRangeResult['rows'],
  columnWidths: WorkbookFile['sheets'][number]['columnWidths'],
): (row: number, column: number) => boolean {
  const rowWrap = new Map<number, boolean>()
  for (const row of rows) {
    if (row.styleIndex === undefined) continue
    rowWrap.set(row.row, styles[row.styleIndex]?.wrapText === true)
  }
  const columnSpans = columnWidths
    .filter((span) => span.styleIndex !== undefined)
    .map((span) => ({
      start: span.startColumn,
      end: span.endColumn,
      wrap: styles[span.styleIndex as number]?.wrapText === true,
    }))
  return (row, column) => {
    const fromRow = rowWrap.get(row)
    if (fromRow !== undefined) return fromRow
    // Match createColumnData: overlapping <col> spans apply in file order, so
    // the last styled span covering the column decides.
    let wrap = false
    for (const span of columnSpans) {
      if (column >= span.start && column <= span.end) wrap = span.wrap
    }
    return wrap
  }
}

/// Rows Excel DOES auto-fit when opening a file: the row is in auto mode
/// (no customHeight — a cached ht alone does not opt out: Excel live-probes
/// re-fit ht="30" rows to 16pt on open), the sheet
/// default is not user-fixed (sheetFormatPr customHeight), the cached ht is
/// not a sub-default spacer, and a loaded cell wraps text or needs more font height.
/// User-fixed heights keep their stored value verbatim (#884); numeric wrap
/// cells and no-wrap manual breaks never change the line count, so neither
/// counts.
export function wrapAutoFitRows(
  cells: WorkbookRangeResult['cells'],
  styles: readonly WorkbookCellStyle[],
  rows: WorkbookRangeResult['rows'],
  columnWidths: WorkbookFile['sheets'][number]['columnWidths'],
  defaultRowHeightFixed: boolean | undefined,
  defaultRowHeight: number | null | undefined,
  range: IRange,
  merges?: WorkbookRangeResult['merges'],
): number[] {
  return [
    ...wrapAutoFitCells(
      cells,
      styles,
      rows,
      columnWidths,
      defaultRowHeightFixed,
      defaultRowHeight,
      range,
      merges,
    ).keys(),
  ].sort((a, b) => a - b)
}

/// Same rule per cell: row -> columns of the wrap cells that qualify it.
export function wrapAutoFitCells(
  cells: WorkbookRangeResult['cells'],
  styles: readonly WorkbookCellStyle[],
  rows: WorkbookRangeResult['rows'],
  columnWidths: WorkbookFile['sheets'][number]['columnWidths'],
  defaultRowHeightFixed: boolean | undefined,
  defaultRowHeight: number | null | undefined,
  range: IRange,
  merges?: WorkbookRangeResult['merges'],
): Map<number, number[]> {
  const qualifying = new Map<number, number[]>()
  if (defaultRowHeightFixed) return qualifying
  const inheritedWrap = inheritedWrapLookup(styles, rows, columnWidths)
  // Excel never grows a row for a merged wrap cell, and measuring one at its
  // anchor column's width invents multi-line heights (a label anchored in a
  // hair-width column measures one character per line). Merge-covered cells
  // must not qualify their row.
  const mergedIntervals = new Map<number, Array<readonly [number, number]>>()
  for (const merge of merges ?? []) {
    for (let row = merge.startRow; row <= merge.endRow; row += 1) {
      if (row < range.startRow || row > range.endRow) continue
      let intervals = mergedIntervals.get(row)
      if (!intervals) {
        intervals = []
        mergedIntervals.set(row, intervals)
      }
      intervals.push([merge.startColumn, merge.endColumn])
    }
  }
  const inMerge = (row: number, column: number): boolean => {
    const intervals = mergedIntervals.get(row)
    if (!intervals) return false
    return intervals.some(([start, end]) => column >= start && column <= end)
  }
  const storedHeights = new Map(rows.map((row) => [row.row, row.height]))
  const rowStyles = new Map(rows.map((row) => [row.row, row.styleIndex]))
  const lockedHeights = new Set<number>()
  const defaultPt = defaultRowHeight ?? 15
  for (const row of rows) {
    if (row.customHeight || (row.height !== undefined && row.height < defaultPt)) {
      lockedHeights.add(row.row)
    }
  }
  for (const cell of cells) {
    if (cell.row < range.startRow || cell.row > range.endRow) continue
    if (cell.column < range.startColumn || cell.column > range.endColumn) continue
    if (lockedHeights.has(cell.row)) continue
    if (inMerge(cell.row, cell.column)) continue
    let index = cell.styleIndex ?? rowStyles.get(cell.row)
    for (const span of index === undefined ? columnWidths : []) {
      if (
        cell.column >= span.startColumn &&
        cell.column <= span.endColumn &&
        span.styleIndex !== undefined
      )
        index = span.styleIndex
    }
    const style = styles[index ?? 0]
    const wraps =
      index === undefined ? inheritedWrap(cell.row, cell.column) : style?.wrapText === true
    // a fold, not a spread: a cell may carry more runs than a call takes arguments
    const size = (cell.rich ?? []).reduce(
      (largest, run) => Math.max(largest, run.size ?? 0),
      style?.fontSize ?? 11,
    )
    const pitch =
      excelRowPitchPx(style?.fontFamily ?? 'Calibri', size, {
        fontBoundingBoxAscent: 0,
        fontBoundingBoxDescent: 0,
      }) || (size * 4) / 3 + 2
    const grows = pitch > ((storedHeights.get(cell.row) ?? defaultPt) * 4) / 3
    const value = cell.value ?? ''
    if (value === '' || !(grows || (wraps && typeof value === 'string'))) continue
    let columns = qualifying.get(cell.row)
    if (!columns) qualifying.set(cell.row, (columns = []))
    columns.push(cell.column)
  }
  return qualifying
}

/// Sub-intervals of [start, end] no interval in `covered` reaches.
export function coverageGaps(
  covered: WrapMeasureCoverage | undefined,
  start: number,
  end: number,
): Array<[number, number]> {
  const gaps: Array<[number, number]> = []
  let cursor = start
  for (const [from, to] of [...(covered ?? [])].sort((a, b) => a[0] - b[0])) {
    if (to < cursor) continue
    if (from > end) break
    if (from > cursor) gaps.push([cursor, from - 1])
    cursor = Math.max(cursor, to + 1)
    if (cursor > end) break
  }
  if (cursor <= end) gaps.push([cursor, end])
  return gaps
}

/// Rows whose qualifying wrap cells include a column no earlier measure of
/// that row has seen — a later column window bringing its own wrapped
/// labels into an already-fit row, never the same window re-patched.
export function wrapRowsOutsideCoverage(
  coverage: ReadonlyMap<number, WrapMeasureCoverage>,
  qualifyingCells: ReadonlyMap<number, readonly number[]>,
): number[] {
  const rows: number[] = []
  for (const [row, columns] of qualifyingCells) {
    const covered = coverage.get(row)
    const seen = (column: number): boolean =>
      covered !== undefined && covered.some(([from, to]) => column >= from && column <= to)
    if (!columns.every(seen)) rows.push(row)
  }
  return rows.sort((a, b) => a - b)
}

export function coverWrapRows(
  coverage: Map<number, WrapMeasureCoverage>,
  rows: readonly number[],
  startColumn: number,
  endColumn: number,
): void {
  for (const row of rows) {
    const covered = coverage.get(row) ?? []
    covered.push([startColumn, endColumn])
    coverage.set(row, covered)
  }
}

export function wrapCoverage(
  state: LazyWorkbookState,
  sheetId: string,
): Map<number, WrapMeasureCoverage> {
  let coverage = state.measuredWrapRows.get(sheetId)
  if (!coverage) state.measuredWrapRows.set(sheetId, (coverage = new Map()))
  return coverage
}

/// Univer's AutoHeightController registers the auto-height interceptor only
/// when the lifecycle reaches Rendered; a measure dispatched before that
/// silently yields nothing. Loads race that stage on open, so early measures
/// queue here and flush when the stage arrives.
export const wrapMeasureGate: {
  ready: boolean
  runtime: UniverRuntime | null
  pending: Array<{ worksheet: UniverWorksheet; rows: readonly number[]; keepTaller: boolean }>
  deferred: Array<() => void>
} = { ready: false, runtime: null, pending: [], deferred: [] }

export function installWrapMeasureLifecycle(runtime: UniverRuntime): { dispose(): void } {
  wrapMeasureGate.ready = false
  wrapMeasureGate.runtime = runtime
  wrapMeasureGate.pending.length = 0
  wrapMeasureGate.deferred.length = 0
  preIndexMeasuredRows.clear()
  return runtime.univerAPI.addEvent(runtime.univerAPI.Event.LifeCycleChanged, (params) => {
    const { stage } = params as { stage: LifecycleStages }
    if (stage < LifecycleStages.Rendered || wrapMeasureGate.ready) return
    wrapMeasureGate.ready = true
    // Let the other lifecycle subscribers (the plugin hooks that create
    // AutoHeightController) run before the queued measures.
    setTimeout(() => {
      for (const item of wrapMeasureGate.pending.splice(0)) {
        measureWrapAutoFitRows(item.worksheet, item.rows, item.keepTaller)
      }
      for (const run of wrapMeasureGate.deferred.splice(0)) run()
    }, 0)
  })
}

/// Rows measured while the sidecar was still indexing (merges incomplete),
/// keyed `unitId:sheetId`. Only these are reset candidates once indexing
/// completes — clearing any other non-qualifying row would wipe legitimate
/// heights (a user autofit, or wrap cells outside the window's columns).
const preIndexMeasuredRows = new Map<string, Set<number>>()

export function trackPreIndexMeasuredRows(key: string, rows: readonly number[]): void {
  if (rows.length === 0) return
  let tracked = preIndexMeasuredRows.get(key)
  if (!tracked) {
    tracked = new Set()
    preIndexMeasuredRows.set(key, tracked)
  }
  for (const row of rows) tracked.add(row)
}

/// Consumes the tracked rows visible in this window. Rows that qualified only
/// without merge knowledge come back in `reset`. Rows that still qualify but
/// share a row with a merge come back in `remeasure`: their pre-index measure
/// ran before Univer knew the merge, so a multi-line merged cell was counted
/// at its anchor column's width — the row must be measured again now that the
/// merge skip applies. Rows untouched by merges were measured correctly and
/// drop out.
export function takeContaminatedRows(
  key: string,
  qualifyingWithoutMerges: readonly number[],
  qualifying: readonly number[],
  merges: WorkbookRangeResult['merges'] = [],
): { reset: number[]; remeasure: number[] } {
  const reset: number[] = []
  const remeasure: number[] = []
  const tracked = preIndexMeasuredRows.get(key)
  if (!tracked || tracked.size === 0) return { reset, remeasure }
  const stillQualified = new Set(qualifying)
  const inMergedRow = (row: number): boolean =>
    merges.some((merge) => row >= merge.startRow && row <= merge.endRow)
  for (const row of qualifyingWithoutMerges) {
    if (!tracked.delete(row)) continue
    if (!stillQualified.has(row)) reset.push(row)
    else if (inMergedRow(row)) remeasure.push(row)
  }
  return { reset, remeasure }
}

/// A wrap measure can run before the sheet's merges are known — the sidecar
/// publishes merges only when the whole part finishes parsing, while windowed
/// reads return as soon as their rows are indexed. Rows contaminated by such
/// a measure keep their absurd auto height forever: once the merges install,
/// the re-measure skips merged cells and yields nothing, so nothing corrects
/// the stored value. Once indexing is complete (merges final), clear the auto
/// height of every row in the window that no longer qualifies.
export function resetStaleWrapAutoHeights(
  runtime: UniverRuntime,
  unitId: string,
  worksheet: UniverWorksheet,
  candidates: readonly number[],
  rows: WorkbookRangeResult['rows'],
  defaultRowHeight: number | null | undefined,
): void {
  if (candidates.length === 0) return
  // Mirrors the lockedHeights rule in wrapAutoFitRows: a cached ht without
  // customHeight is still auto mode — such a row can carry a poisoned
  // measure too, and resets back to its stored file height. customHeight and
  // sub-default spacer heights stay verbatim.
  const defaultPt = defaultRowHeight ?? 15
  const locked = new Set<number>()
  for (const row of rows) {
    if (row.customHeight || (row.height !== undefined && row.height < defaultPt)) {
      locked.add(row.row)
    }
  }
  const resetRows = candidates.filter((row) => !locked.has(row))
  if (resetRows.length === 0) return
  // Purge these rows from measures still queued behind the Rendered gate:
  // the lifecycle flush would re-run the merge-less list and re-poison them.
  const sheetId = worksheet.getSheetId()
  const resetSet = new Set(resetRows)
  for (const [index, item] of wrapMeasureGate.pending.entries()) {
    if (item.worksheet.getSheetId() !== sheetId) continue
    wrapMeasureGate.pending[index] = {
      ...item,
      rows: item.rows.filter((row) => !resetSet.has(row)),
    }
  }
  const snapshot = worksheet.getSheet().getSnapshot()
  const rowData = snapshot.rowData as
    Record<number, { ah?: number; h?: number } | undefined> | undefined
  if (!rowData) return
  const stale: Array<{ row: number; autoHeight: undefined }> = []
  for (const row of resetRows) {
    if (rowData[row]?.ah === undefined) continue
    stale.push({ row, autoHeight: undefined })
  }
  if (stale.length === 0) return
  journalSuppression.active = true
  try {
    runtime.univerAPI.syncExecuteCommand('sheet.mutation.set-worksheet-row-auto-height', {
      unitId,
      subUnitId: worksheet.getSheetId(),
      rowsAutoHeightInfo: stale,
    })
  } finally {
    journalSuppression.active = false
  }
}

/// Runs the user-autofit measurement channel over the qualifying rows. The
/// load gate must be DOWN (this is the one load-time measure Excel really
/// does); the undo/journal suppression stays up so opening a file neither
/// pollutes undo nor dirties the document. Univer's measure never shrinks a
/// row below the sheet default, so single-line wrap rows are untouched.
/// Excel fits a row over every cell in it, while Univer sees only the cells
/// resident at the time: `keepTaller` keeps a height an earlier window
/// measured when the current one (its cells since evicted) comes out
/// shorter. Only a measure that must correct a too-tall row turns it off.
export function measureWrapAutoFitRows(
  worksheet: UniverWorksheet,
  rowsToMeasure: readonly number[],
  keepTaller = true,
): void {
  if (rowsToMeasure.length === 0) return
  if (!wrapMeasureGate.ready) {
    wrapMeasureGate.pending.push({ worksheet, rows: rowsToMeasure, keepTaller })
    return
  }
  const before = keepTaller ? readAutoHeights(worksheet, rowsToMeasure) : new Map<number, number>()
  journalSuppression.active = true
  try {
    let start = rowsToMeasure[0] as number
    let previous = start
    for (const row of rowsToMeasure.slice(1)) {
      if (row === previous + 1) {
        previous = row
        continue
      }
      worksheet.setRowAutoHeight(start, previous - start + 1)
      start = row
      previous = row
    }
    worksheet.setRowAutoHeight(start, previous - start + 1)
  } finally {
    journalSuppression.active = false
  }
  if (before.size > 0) restoreTallerAutoHeights(worksheet, before)
}

function readAutoHeights(worksheet: UniverWorksheet, rows: readonly number[]): Map<number, number> {
  const heights = new Map<number, number>()
  // Optional chaining for unit-test worksheet doubles without a model.
  const rowData = (
    worksheet as {
      getSheet?: () => { getSnapshot?: () => { rowData?: Record<number, { ah?: number }> } }
    }
  )
    .getSheet?.()
    ?.getSnapshot?.()?.rowData
  if (!rowData) return heights
  for (const row of rows) {
    const ah = rowData[row]?.ah
    if (ah !== undefined) heights.set(row, ah)
  }
  return heights
}

function restoreTallerAutoHeights(worksheet: UniverWorksheet, before: Map<number, number>): void {
  const runtime = wrapMeasureGate.runtime
  if (!runtime) return
  const after = readAutoHeights(worksheet, [...before.keys()])
  const taller: Array<{ row: number; autoHeight: number }> = []
  for (const [row, autoHeight] of before) {
    if ((after.get(row) ?? 0) < autoHeight) taller.push({ row, autoHeight })
  }
  if (taller.length === 0) return
  journalSuppression.active = true
  try {
    runtime.univerAPI.syncExecuteCommand('sheet.mutation.set-worksheet-row-auto-height', {
      unitId: worksheet.getSheet().getUnitId(),
      subUnitId: worksheet.getSheetId(),
      rowsAutoHeightInfo: taller,
    })
  } finally {
    journalSuppression.active = false
  }
}
