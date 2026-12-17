// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { keepActiveSheet } from '../sheet-focus'
import {
  type IRange,
  CellValueType,
  type ICellData,
  type IStyleData,
  type ICommandService,
  WrapStrategy,
} from '@univerjs/core'
import { CENTER_ACROSS_END_KEY } from '../center-continuous'
import { notifyCfStreamWindow } from '../cf-formula-fold'
import type { WorkbookRangeResult, WorkbookCellStyle, WorkbookFile } from '../../shared/desktop-api'
import {
  type EditJournal,
  bulkConstantFillValueAt,
  journalEntriesInRange,
  fromNeutralStyle,
  recordSetRangeValues,
} from '../edit-journal'
import { sharedFormulaResolverFor } from '../shared-formula-journal'
import { isPlainArithmeticFormula } from '../formula-cached-fallback'
import { formatForMeasure, SHRINK_TO_FIT_KEY } from '../numfmt-fix'
import {
  type UniverWorksheet,
  type LazyWorkbookState,
  journalSuppression,
  type UniverRuntime,
  type PinnedClosureCell,
  loadAutoHeightSuppression,
} from '../univer-state'
import { noteFormulaStreamChunk } from '../formula-stream-hold'
import { type HiddenRowsInfo, withRowColOverrides } from './row-properties'
import { cachedFormulaCellData, formulaCellKeepsCache, EXCEL_ERROR_LITERALS } from './formula-cache'
import { numericWrapOverride, shrinkToFitApplies, joinManualBreaks } from './wrap-autofit'
import { applyTableBanding, applyPivotStyling } from './table-pivot-styling'
import {
  fontTextStyleOf,
  toRichTextDocument,
  centerContinuousRunEnds,
  shrinkScaleFor,
  scaledFontSize,
  cellFontTextStyle,
} from './cell-text'
import { toUniverStyle } from './style-map'

export function applyMerges(
  worksheet: UniverWorksheet,
  state: LazyWorkbookState,
  sheetId: string,
  merges: WorkbookRangeResult['merges'],
): void {
  if (merges.length === 0) return
  let applied = state.appliedMerges.get(sheetId)
  if (!applied) {
    applied = new Set()
    state.appliedMerges.set(sheetId, applied)
  }
  journalSuppression.active = true
  // .merge() re-selects each merged range (AddMergeRedoSelectionsOperation),
  // so a file load would leave a phantom selection highlight on whichever
  // merge happened to apply last. Remember the real selection and put it back.
  let activeBefore: string | null
  try {
    activeBefore = worksheet.getSelection()?.getActiveRange()?.getA1Notation() ?? null
  } catch {
    activeBefore = null
  }
  let appliedAny = false
  try {
    for (const merge of merges) {
      const key = `${merge.startRow}:${merge.startColumn}:${merge.endRow}:${merge.endColumn}`
      if (applied.has(key)) continue
      applied.add(key)
      try {
        worksheet
          .getRange(
            merge.startRow,
            merge.startColumn,
            merge.endRow - merge.startRow + 1,
            merge.endColumn - merge.startColumn + 1,
          )
          .merge()
        appliedAny = true
      } catch {
        // An overlapping merge from a previous partial pass is not fatal.
      }
    }
  } finally {
    journalSuppression.active = false
  }
  if (appliedAny && activeBefore) {
    try {
      worksheet.getRange(activeBefore).activate()
    } catch {
      // Selection restore is cosmetic; never fail the load over it.
    }
  }
}

export function isActiveSheet(runtime: UniverRuntime, sheetId: string): boolean {
  return runtime.univerAPI.getActiveWorkbook()?.getActiveSheet()?.getSheetId() === sheetId
}

export function normalizeVisibleRange(
  visible: IRange | null | undefined,
  rowCount: number,
  columnCount: number,
): IRange {
  const fallback = {
    startRow: 0,
    endRow: Math.min(79, Math.max(0, rowCount - 1)),
    startColumn: 0,
    endColumn: Math.min(25, Math.max(0, columnCount - 1)),
  }
  if (
    !visible ||
    !Number.isFinite(visible.startRow) ||
    !Number.isFinite(visible.endRow) ||
    !Number.isFinite(visible.startColumn) ||
    !Number.isFinite(visible.endColumn) ||
    visible.startRow > visible.endRow ||
    visible.startColumn > visible.endColumn ||
    visible.startRow >= rowCount ||
    visible.startColumn >= columnCount
  ) {
    return fallback
  }
  return {
    startRow: Math.max(0, Math.trunc(visible.startRow)),
    endRow: Math.min(rowCount - 1, Math.max(0, Math.trunc(visible.endRow))),
    startColumn: Math.max(0, Math.trunc(visible.startColumn)),
    endColumn: Math.min(columnCount - 1, Math.max(0, Math.trunc(visible.endColumn))),
  }
}

export function createBufferedRange(
  visible: IRange,
  rowCount: number,
  columnCount: number,
): IRange {
  const rowBuffer = 80
  const columnBuffer = 8
  // Frozen panes are protected from eviction in patchWorksheetRange rather
  // than folded into this range — startRow=0 at deep scroll would blow the
  // sidecar's 20k-cell request limit.
  return {
    startRow: Math.max(0, visible.startRow - rowBuffer),
    endRow: Math.min(rowCount - 1, visible.endRow + rowBuffer),
    startColumn: Math.max(0, visible.startColumn - columnBuffer),
    endColumn: Math.min(columnCount - 1, visible.endColumn + columnBuffer),
  }
}

export function containsRange(container: IRange, requested: IRange): boolean {
  return (
    container.startRow <= requested.startRow &&
    container.endRow >= requested.endRow &&
    container.startColumn <= requested.startColumn &&
    container.endColumn >= requested.endColumn
  )
}

/// Remembers each formula cell's file-cached value before the engine gets a
/// chance to recalculate it, so the display fallback can restore Excel's
/// result when that recalculation errors. Only needed where formulas are
/// handed to the engine (useFormulas paths).
export function recordCachedFormulaValues(
  state: LazyWorkbookState,
  sheetId: string,
  cells: WorkbookRangeResult['cells'],
): void {
  let cached = state.cachedFormulaValues.get(sheetId)
  for (const cell of cells) {
    if (!cell.formula || cell.value === null || cell.value === undefined) continue
    if (!cached) {
      cached = new Map()
      state.cachedFormulaValues.set(sheetId, cached)
    }
    cached.set(`${cell.row}:${cell.column}`, cell.value)
  }
}

export function patchWorksheetRange(
  worksheet: UniverWorksheet,
  previousRange: IRange | undefined,
  range: IRange,
  cells: WorkbookRangeResult['cells'],
  styles: readonly WorkbookCellStyle[],
  hyperlinks: WorkbookRangeResult['hyperlinks'],
  tables: WorkbookFile['sheets'][number]['tables'],
  pivotTables: WorkbookFile['sheets'][number]['pivotTables'],
  freeze: WorkbookFile['sheets'][number]['freeze'],
  useFormulas = false,
  journal?: EditJournal,
  pinned?: ReadonlyMap<string, PinnedClosureCell>,
  recalcOverlay?: ReadonlyMap<string, PinnedClosureCell>,
  arrayFollowers?: ReadonlySet<string>,
  rowColStyleKeys?: ReadonlySet<string>,
  inheritedWrap?: (row: number, column: number) => boolean,
  hiddenRows?: HiddenRowsInfo,
): void {
  noteFormulaStreamChunk()
  // Windowed CF formula registrations follow the loaded row window; report
  // it before the patch so rules installed right after see it. Best-effort:
  // without a sheet id (unit-test worksheet doubles) windowing simply stays
  // off and CF registrations keep their full folded ranges.
  const streamSheetId = (worksheet as { getSheet?: () => { getSheetId?: () => string } })
    .getSheet?.()
    ?.getSheetId?.()
  if (streamSheetId) notifyCfStreamWindow(streamSheetId, range.startRow, range.endRow)
  journalSuppression.active = true
  // Installing file content must keep every row at its stored height — Excel
  // does not re-measure on open — while leaving rows in auto mode for edits.
  loadAutoHeightSuppression.active = true
  try {
    keepActiveSheet(worksheet, () => {
      const lastResults = journal && gridFormulaResults(worksheet, journal, range)
      patchWorksheetRangeInner(
        worksheet,
        previousRange,
        range,
        cells,
        styles,
        tables,
        pivotTables,
        freeze,
        useFormulas,
        arrayFollowers,
        rowColStyleKeys,
        inheritedWrap,
        pinned?.size ? new Set(pinned.keys()) : undefined,
        hiddenRows,
      )
      // Closure cells are engine-owned: streaming skips them entirely (see
      // pinnedKeys in the inner patcher) instead of evict-and-re-pin — every
      // rewrite re-dirtied the whole dependency web, so each scroll chunk
      // re-ran thousands of formulas and painted mid-cascade values (an
      // incremental date chain recomputed from an emptied anchor shows year
      // 1900). The journal overlay still runs after so
      // user edits always win.
      if (recalcOverlay?.size) applyPinnedOverlay(worksheet, recalcOverlay, previousRange, range)
      if (journal) applyJournalOverlay(worksheet, journal, range, lastResults)
    })
  } finally {
    journalSuppression.active = false
    loadAutoHeightSuppression.active = false
  }
}

export function applyPinnedOverlay(
  worksheet: UniverWorksheet,
  pinned: ReadonlyMap<string, PinnedClosureCell>,
  previousRange: IRange | undefined,
  range: IRange,
): void {
  const covers = (candidate: IRange, row: number, column: number): boolean =>
    row >= candidate.startRow &&
    row <= candidate.endRow &&
    column >= candidate.startColumn &&
    column <= candidate.endColumn
  const cells = new SparseCells()
  for (const [key, cell] of pinned) {
    const [rowText, columnText] = key.split(':')
    const row = Number(rowText)
    const column = Number(columnText)
    if (!covers(range, row, column) && !(previousRange && covers(previousRange, row, column))) {
      continue
    }
    cells.set(
      row,
      column,
      cell.f !== undefined
        ? cachedFormulaCellData(cell.f, cell.v)
        : typeof cell.v === 'string' && cell.v !== ''
          ? { v: cell.v, t: CellValueType.STRING }
          : { v: cell.v ?? null },
    )
  }
  cells.write(worksheet)
}

/**
 * Cells for one sparse write. Every set-range-values write makes Univer rebuild the
 * whole workbook's formula map (FormulaDataModel.updateFormulaData), so an overlay
 * written cell by cell cost (cells x workbook cells): a 50,000-row window of pinned
 * formulas froze the tab for minutes. One write per step costs one rebuild.
 */
class SparseCells {
  private readonly rows = new Map<number, Map<number, ICellData>>()
  private top = Infinity
  private bottom = -Infinity
  private left = Infinity
  private right = -Infinity

  set(row: number, column: number, cell: ICellData): void {
    let cells = this.rows.get(row)
    if (!cells) this.rows.set(row, (cells = new Map()))
    cells.set(column, cell)
    this.top = Math.min(this.top, row)
    this.bottom = Math.max(this.bottom, row)
    this.left = Math.min(this.left, column)
    this.right = Math.max(this.right, column)
  }

  /**
   * One set-range-values write of the cells (absolute coordinates), then empty. A
   * style-only write runs the mutation with onlyLocal, which Univer's formula
   * controllers skip: they read cells without `f` as formulas removed
   * (style-replay-undo.ts).
   */
  write(worksheet: UniverWorksheet, styleOnly = false): void {
    if (this.rows.size === 0) return
    const matrix: Record<number, Record<number, ICellData>> = {}
    for (const [row, cells] of this.rows) matrix[row] = Object.fromEntries(cells)
    const range = worksheet.getRange(
      this.top,
      this.left,
      this.bottom - this.top + 1,
      this.right - this.left + 1,
    )
    if (styleOnly) {
      // Univer's merge retypes a value the write does not name: a text "007" (a cached
      // formula result too) would become the number 7, so the write names its text type
      const cells = worksheet.getSheet()
      for (const [row, columns] of Object.entries(matrix))
        for (const [column, cell] of Object.entries(columns))
          if (cells.getCellRaw(+row, +column)?.t === CellValueType.STRING)
            cell.t = CellValueType.STRING
      const { _commandService: commands } = range as unknown as { _commandService: ICommandService }
      commands.syncExecuteCommand(
        'sheet.mutation.set-range-values',
        { unitId: range.getUnitId(), subUnitId: range.getSheetId(), cellValue: matrix },
        { onlyLocal: true },
      )
    } else range.setValues(matrix)
    this.rows.clear()
    this.top = this.left = Infinity
    this.bottom = this.right = -Infinity
  }
}

/**
 * The results the grid shows for the session's formulas in `range`, read before a reload
 * wipes them: a formula the reload installs again keeps its last result, as Excel does in
 * Manual calculation until the user recalculates. The file's cached result is no
 * substitute, since a session edit of a precedent makes it stale.
 */
export function gridFormulaResults(
  worksheet: UniverWorksheet,
  journal: EditJournal,
  range: IRange,
): Map<string, ICellData> {
  const results = new Map<string, ICellData>()
  const cells = worksheet.getSheet()
  for (const { row, column, formula } of journalEntriesInRange(
    journal,
    worksheet.getSheetId(),
    range,
  )) {
    if (!formula) continue
    const cell = cells.getCellRaw(row, column)
    if (cell?.f !== formula || cell.v === undefined || cell.v === null) continue
    results.set(`${row}:${column}`, { v: cell.v, ...(cell.t ? { t: cell.t } : {}) })
  }
  return results
}

export function applyJournalOverlay(
  worksheet: UniverWorksheet,
  journal: EditJournal,
  range: IRange,
  lastResults?: ReadonlyMap<string, ICellData>,
): void {
  const sheetId = worksheet.getSheetId()
  const fills = journal.bulkConstantFills?.get(sheetId) ?? []
  for (const fill of fills) {
    const startRow = Math.max(range.startRow, fill.startRow)
    const endRow = Math.min(range.endRow, fill.endRow)
    const startColumn = Math.max(range.startColumn, fill.startColumn)
    const endColumn = Math.min(range.endColumn, fill.endColumn)
    if (startRow > endRow || startColumn > endColumn) continue
    const rows = endRow - startRow + 1
    const columns = endColumn - startColumn + 1
    const matrix = Array.from({ length: rows }, (_unused, rowOffset) =>
      Array.from({ length: columns }, (_unusedColumn, columnOffset) => {
        const result = bulkConstantFillValueAt(
          journal,
          sheetId,
          startRow + rowOffset,
          startColumn + columnOffset,
        )
        return result.found ? { v: result.value } : {}
      }),
    )
    worksheet.getRange(startRow, startColumn, rows, columns).setValues(matrix)
  }
  // Each cell's steps keep their order (a style reset before its formula, a style
  // after its value); steps of different cells are independent, so each step is one
  // write for the whole window (SparseCells).
  const resetsFirst = new SparseCells()
  const contents = new SparseCells()
  const resetsAfter = new SparseCells()
  const styles = new SparseCells()
  const cleared: { row: number; column: number }[] = []
  for (const entry of journalEntriesInRange(journal, sheetId, range)) {
    // The set-range-values mutation merges style patches, so re-applying the
    // delta over the just-installed original reproduces the edited look. A
    // formula takes its delta in the same write (after any reset): a
    // style-only write after a formula makes Univer's formula controller
    // drop the formula. A formula the reload just installed (a cell a row insert
    // moved) gets only its style, so it keeps its cached value.
    const style = entry.style ? { s: fromNeutralStyle(entry.style) as IStyleData } : null
    const { row, column } = entry
    const installed =
      !!entry.formula && worksheet.getSheet().getCellRaw(row, column)?.f === entry.formula
    if (entry.hasValue && entry.formula && !installed) {
      if (entry.styleReset) resetsFirst.set(row, column, { s: null } as unknown as ICellData)
      contents.set(row, column, {
        f: entry.formula,
        ...lastResults?.get(`${row}:${column}`),
        ...style,
      })
      continue
    }
    if (entry.hasValue && !entry.formula) {
      // Replayed rich/multiline docs need the same cell-font base as the
      // load path; the cell's composed style is already installed here.
      const baseFont = (): IStyleData =>
        fontTextStyleOf(worksheet.getSheet().getComposedCellStyle(row, column))
      if (entry.value === null) cleared.push({ row, column })
      else if (entry.rich && typeof entry.value === 'string') {
        contents.set(row, column, {
          p: toRichTextDocument(entry.value, [...entry.rich], baseFont()),
        })
      } else if (typeof entry.value === 'string' && entry.value.includes('\n')) {
        contents.set(row, column, { p: toRichTextDocument(entry.value, [], baseFont()) })
      } else {
        // only a forced string stays text through the style write below; p: a file's
        // rich text would otherwise keep showing
        const t = entry.text ? { t: CellValueType.FORCE_STRING } : {}
        contents.set(row, column, { v: entry.value, p: null, ...t })
      }
    }
    if (entry.styleReset) resetsAfter.set(row, column, { s: null } as unknown as ICellData)
    if (style) styles.set(row, column, style)
  }
  resetsFirst.write(worksheet)
  for (const { row, column } of cleared) worksheet.getRange(row, column, 1, 1).clearContent()
  contents.write(worksheet)
  // a file formula under a style-only entry stays, with its cached value
  resetsAfter.write(worksheet, true)
  styles.write(worksheet, true)
}

export function patchWorksheetRangeInner(
  worksheet: UniverWorksheet,
  previousRange: IRange | undefined,
  range: IRange,
  cells: WorkbookRangeResult['cells'],
  styles: readonly WorkbookCellStyle[],
  tables: WorkbookFile['sheets'][number]['tables'],
  pivotTables: WorkbookFile['sheets'][number]['pivotTables'],
  freeze: WorkbookFile['sheets'][number]['freeze'],
  useFormulas: boolean,
  arrayFollowers?: ReadonlySet<string>,
  rowColStyleKeys?: ReadonlySet<string>,
  inheritedWrap?: (row: number, column: number) => boolean,
  pinnedKeys?: ReadonlySet<string>,
  hiddenRows?: HiddenRowsInfo,
): void {
  if (previousRange) {
    // Frozen rows/columns stay visible while scrolling, so never evict them —
    // later viewport patches don't include them and they'd go blank.
    const clearStartRow = Math.max(previousRange.startRow, freeze?.frozenRows ?? 0)
    const clearStartColumn = Math.max(previousRange.startColumn, freeze?.frozenColumns ?? 0)
    if (clearStartRow <= previousRange.endRow && clearStartColumn <= previousRange.endColumn) {
      // Evict with a raw null-cell write, never clearContent()/clearFormat():
      // those facade calls run ClearSelectionContent/Format COMMANDS, whose
      // plugin interceptors apply user-level semantics to the CURRENT
      // SELECTION — conditional formatting strips the selected cells from
      // every rule, a rule-range rectangle decomposition that costs seconds
      // per eviction on wide rules and permanently fragments the rule
      // (gladoffice#158). Eviction is internal bookkeeping; only cells move.
      // Engine-owned closure cells must survive the eviction ({} is a merge
      // no-op, so pinned cells stay untouched — clearing and re-installing a
      // formula re-dirties its whole dependency web).
      const clearRows = previousRange.endRow - clearStartRow + 1
      const clearColumns = previousRange.endColumn - clearStartColumn + 1
      const wipe: ICellData[][] = Array.from({ length: clearRows }, (_unused, rowOffset) =>
        Array.from({ length: clearColumns }, (_unusedColumn, columnOffset) =>
          pinnedKeys?.has(`${clearStartRow + rowOffset}:${clearStartColumn + columnOffset}`)
            ? {}
            : { v: null, f: null, si: null, p: null, s: null, t: null, custom: null },
        ),
      )
      worksheet.getRange(clearStartRow, clearStartColumn, clearRows, clearColumns).setValues(wipe)
    }
  }
  const rows = range.endRow - range.startRow + 1
  const columns = range.endColumn - range.startColumn + 1
  const matrix: ICellData[][] = Array.from({ length: rows }, () =>
    Array.from({ length: columns }, () => ({})),
  )
  const overrideCells: Array<[number, number]> = []
  const centerAcrossEnds = centerContinuousRunEnds(cells, range, styles)
  for (const cell of cells) {
    if (
      cell.row < range.startRow ||
      cell.row > range.endRow ||
      cell.column < range.startColumn ||
      cell.column > range.endColumn
    ) {
      continue
    }
    // Engine-owned closure cell: leave the {} merge no-op in the matrix —
    // rewriting the formula would re-dirty its dependency web (r141).
    if (pinnedKeys?.has(`${cell.row}:${cell.column}`)) continue
    const keepsCache = useFormulas && formulaCellKeepsCache(cell)
    // A formula cell with no cached value must show blank — falling back to
    // the formula string would print it as literal text (r141 reopen: cache
    // mode painted "=A750+1" walls). The formula-string fallback survives
    // only for engine-installed cells, where displayValue is never painted.
    const displayValue =
      cell.value ?? (cell.formula ? (useFormulas && !keepsCache ? cell.formula : '') : '') ?? ''
    const row = matrix[cell.row - range.startRow]
    const style = cell.styleIndex === undefined ? undefined : styles[cell.styleIndex]
    // CSE array follower: its dead cached value would block the master's
    // spill with #SPILL!; keep the style, let the engine fill the content.
    // Clear explicitly — an earlier viewport install may have put the
    // cached value there, and a bare style patch would leave it.
    if (useFormulas && arrayFollowers?.has(`${cell.row}:${cell.column}`)) {
      if (row) {
        row[cell.column - range.startColumn] = {
          v: null,
          f: null,
          si: null,
          p: null,
          t: null,
          s: style ? toUniverStyle(style) : null,
        }
        if (style && rowColStyleKeys?.size) {
          overrideCells.push([cell.row - range.startRow, cell.column - range.startColumn])
        }
      }
      continue
    }
    const multiline = typeof displayValue === 'string' && displayValue.includes('\n')
    // Excel honors manual line breaks only when the cell wraps; with wrap off
    // it renders the lines joined on a single line at the stored row height.
    // A cell xf is complete, so it alone decides; only xf-less cells inherit
    // wrap from the row/column default.
    // Distributed text wraps without the flag (distributed-align.ts).
    const wrapsEffective = style
      ? style.wrapText === true ||
        style.horizontalAlignment === 'distributed' ||
        style.verticalAlignment === 'distributed'
      : (inheritedWrap?.(cell.row, cell.column) ?? false)
    const joinLines = multiline && !wrapsEffective
    // Wrap inherited from a row/column default counts too: Excel never
    // wraps numbers regardless of where the wrap flag comes from.
    const numericNoWrap = numericWrapOverride(displayValue, wrapsEffective)
    // shrinkToFit: bake the reduced size into the cell style so both the
    // plain and rich render paths see it. Numbers shrink on their formatted
    // text like Excel (#### is only for cells without shrink). Formula cells
    // are skipped in formula mode — their display text isn't known until
    // the engine evaluates.
    const shrinkText =
      typeof displayValue === 'string'
        ? displayValue
        : typeof displayValue === 'number'
          ? formatForMeasure(style?.numberFormat, displayValue)
          : String(displayValue)
    const shrinks = shrinkToFitApplies(style, shrinkText, Boolean(useFormulas && cell.formula))
    const shrinkScale = shrinks
      ? shrinkScaleFor(
          worksheet,
          cell.row,
          cell.column,
          // Joined manual breaks display as one line, so fit that line —
          // the widest fragment alone would under-shrink.
          joinLines ? joinManualBreaks(shrinkText) : shrinkText,
          style,
          cell.rich,
          centerAcrossEnds.get(cell.row)?.get(cell.column),
        )
      : 1
    const effectiveStyle =
      shrinkScale >= 1 || !style
        ? style
        : { ...style, fontSize: scaledFontSize(style.fontSize ?? 11, shrinkScale) }
    if (row) {
      row[cell.column - range.startColumn] = {
        // Explicit string typing: bare `v` lets Univer coerce numeric-looking
        // text ("007", phone numbers) into numbers.
        ...((cell.rich || effectiveStyle?.vertAlign) &&
        displayValue !== '' &&
        (cell.rich || !(useFormulas && cell.formula && !keepsCache))
          ? {
              p: toRichTextDocument(
                joinLines ? joinManualBreaks(shrinkText) : shrinkText,
                joinLines
                  ? cell.rich?.map((run) => ({ ...run, text: joinManualBreaks(run.text) }))
                  : cell.rich,
                cellFontTextStyle(effectiveStyle),
                shrinkScale,
              ),
              ...(typeof displayValue !== 'string' ? { v: displayValue } : {}),
              // Excel joins manual breaks only visually — CHAR(10) stays in
              // the stored value; keep v raw so formulas and copies see it.
              ...(joinLines ? { v: displayValue, t: CellValueType.STRING } : {}),
            }
          : useFormulas && cell.formula && !keepsCache
            ? // No cached value: leave v unset so the engine computes instead
              // of showing the formula text as a literal. An error-literal
              // cache means the last writer could not evaluate the formula
              // (LibreOffice caches #NAME? for functions it lacks) — drop it
              // too, so the engine recomputes like Excel does on open.
              // Plain-arithmetic formulas also recompute: the engine handles
              // them at full parity, and Excel's own recalc-on-open shows
              // #VALUE! where a stale cache still holds a number (comma-
              // decimal text summed before the cells went text). Array
              // masters with a usable cache never reach here (keepsCache).
              cell.value === null ||
              cell.value === undefined ||
              (typeof cell.value === 'string' && EXCEL_ERROR_LITERALS.has(cell.value)) ||
              isPlainArithmeticFormula(cell.formula)
              ? { f: cell.formula }
              : cachedFormulaCellData(cell.formula, cell.value)
            : typeof displayValue === 'string' && joinLines
              ? // Excel joins manual breaks only visually — CHAR(10) stays in
                // the stored value. Render the joined line through the doc
                // model and keep v raw for formulas, edits, and copies.
                {
                  v: displayValue,
                  t: CellValueType.STRING,
                  p: toRichTextDocument(
                    joinManualBreaks(displayValue),
                    [],
                    cellFontTextStyle(effectiveStyle),
                  ),
                }
              : typeof displayValue === 'string' &&
                  (multiline || style?.horizontalAlignment === 'justify')
                ? // The document path keeps manual lines and supports justification.
                  { p: toRichTextDocument(displayValue, [], cellFontTextStyle(effectiveStyle)) }
                : typeof displayValue === 'string' && displayValue !== ''
                  ? { v: displayValue, t: CellValueType.STRING }
                  : displayValue === ''
                    ? cell.value === ''
                      ? // A real empty-string value (shared string / inlineStr
                        // ''): keep it a STRING so copies and saves carry it —
                        // Excel keeps such cells non-blank (=ref returns '',
                        // =ref+1 is #VALUE!, COUNTA counts it).
                        { v: '', t: CellValueType.STRING }
                      : // Style-only cells (`<c r="B3" s="170"/>`, value null):
                        // `v: ''` would make them empty STRINGS, and a formula
                        // referencing one then returns '' where Excel returns 0
                        // (a serial-0 date shows 1900/1/0, a plain 0 shows 0 —
                        // not blank). `v: null` clears any earlier value and
                        // keeps them value-less.
                        { v: null }
                    : { v: displayValue }),
        ...(effectiveStyle || numericNoWrap
          ? {
              s: {
                // Hyperlinked cells keep the file's own font: Excel styles a
                // link via the cell xf, so injecting blue/underline here
                // overrode plain-styled links.
                ...(effectiveStyle ? toUniverStyle(effectiveStyle) : {}),
                ...(numericNoWrap ? { tb: WrapStrategy.CLIP } : {}),
              },
            }
          : {}),
        ...(style?.horizontalAlignment === 'fill' || (shrinks && typeof displayValue === 'number')
          ? {
              custom: {
                ...(shrinks && typeof displayValue === 'number'
                  ? { [SHRINK_TO_FIT_KEY]: true }
                  : {}),
                ...(style?.horizontalAlignment === 'fill' ? { horizontalAlignment: 'fill' } : {}),
              },
            }
          : {}),
      }
      if (effectiveStyle?.underlineStyle?.endsWith('Accounting')) {
        const data = row[cell.column - range.startColumn]!
        data.custom = { ...data.custom, accountingUnderline: effectiveStyle.underlineStyle }
      }
      // Only cells with their own xf override row/col defaults.
      if (effectiveStyle && rowColStyleKeys?.size) {
        overrideCells.push([cell.row - range.startRow, cell.column - range.startColumn])
      }
    }
  }
  // Mark the run end on the anchor so the render patch (center-continuous.ts)
  // can widen the centering/clip box.
  for (const [rowIndex, rowEnds] of centerAcrossEnds) {
    for (const [columnIndex, end] of rowEnds) {
      const anchor = matrix[rowIndex - range.startRow]?.[columnIndex - range.startColumn]
      if (anchor) anchor.custom = { ...anchor.custom, [CENTER_ACROSS_END_KEY]: end }
    }
  }
  applyTableBanding(matrix, range, tables, hiddenRows)
  applyPivotStyling(matrix, range, pivotTables)
  // Bake the row/col-default overrides only after banding: the table/pivot
  // stripes treat any present bg/cl as the cell's own and must see the raw
  // xf, and a stripe fill they add counts as explicit (never overridden).
  for (const [rowIndex, columnIndex] of overrideCells) {
    const s = matrix[rowIndex]?.[columnIndex]?.s
    if (s && typeof s === 'object') {
      withRowColOverrides(s as IStyleData, rowColStyleKeys, styles[0])
    }
  }
  // No blanket auto-height sweep here: rows with a stored ht (or a fixed
  // sheet default) render verbatim like Excel; the caller raises
  // loadAutoHeightSuppression so the SetRangeValues interceptor stays quiet.
  // The one measure Excel really performs on open — auto rows with wrapped
  // text — runs afterwards via measureWrapAutoFitRows.
  worksheet.getRange(range.startRow, range.startColumn, rows, columns).setValues(matrix)
}

/// Bounds of a Univer cell matrix (`{row: {col: cell}}`), for move-range
/// mutations that omit explicit from/to ranges.
export function matrixBounds(value: unknown): IRange | null {
  if (typeof value !== 'object' || value === null) return null
  let startRow = Number.POSITIVE_INFINITY
  let endRow = -1
  let startColumn = Number.POSITIVE_INFINITY
  let endColumn = -1
  for (const [rowKey, rowValue] of Object.entries(value)) {
    const row = Number(rowKey)
    if (!Number.isInteger(row) || typeof rowValue !== 'object' || rowValue === null) continue
    for (const columnKey of Object.keys(rowValue)) {
      const column = Number(columnKey)
      if (!Number.isInteger(column)) continue
      startRow = Math.min(startRow, row)
      endRow = Math.max(endRow, row)
      startColumn = Math.min(startColumn, column)
      endColumn = Math.max(endColumn, column)
    }
  }
  if (endRow < 0 || endColumn < 0) return null
  return { startRow, endRow, startColumn, endColumn }
}

// Bounds the transient set-range payloads; the cell matrix and the journal
// still hold the whole range.
const SNAPSHOT_BATCH_CELLS = 200_000

/// Journals every cell of a just-reordered (sorted) range straight from the
/// model, so the save writes the on-screen result. Every size is journaled,
/// or the save would write the range unsorted while the screen shows it sorted.
export function journalRangeSnapshot(
  runtime: UniverRuntime,
  state: LazyWorkbookState,
  sheetId: string,
  range: IRange,
  order?: Readonly<Record<number, number>>,
): void {
  const workbook = runtime.univerAPI.getActiveWorkbook()
  const worksheet = workbook?.getSheetBySheetId(sheetId)
  if (!workbook || !worksheet) return
  const rows = range.endRow - range.startRow + 1
  const columns = range.endColumn - range.startColumn + 1
  if (rows <= 0 || columns <= 0) return
  const cellDatas = worksheet
    .getRange(range.startRow, range.startColumn, rows, columns)
    .getCellDatas()
  const styles = workbook.getWorkbook().getStyles()
  // Reorder params map target row → source row; invert to find where the
  // cell that used to sit at a row ended up, so its style can be compared.
  const priorRowOf = new Map<number, number>()
  for (const [target, source] of Object.entries(order ?? {})) {
    priorRowOf.set(Number(source), Number(target))
  }
  const resolveSharedFormula = sharedFormulaResolverFor(runtime, sheetId)
  const batchRows = Math.max(1, Math.floor(SNAPSHOT_BATCH_CELLS / columns))
  for (let batchStart = 0; batchStart < rows; batchStart += batchRows) {
    const batchEnd = Math.min(rows, batchStart + batchRows)
    const resets: Record<number, Record<number, { s: null }>> = {}
    const cellValue: Record<number, Record<number, unknown>> = {}
    for (let rowOffset = batchStart; rowOffset < batchEnd; rowOffset += 1) {
      const row = range.startRow + rowOffset
      const rowValues: Record<number, unknown> = {}
      for (let columnOffset = 0; columnOffset < columns; columnOffset += 1) {
        const column = range.startColumn + columnOffset
        const cell = cellDatas[rowOffset]?.[columnOffset]
        // Interned style ids mean nothing to the file; the pool resolves them
        // (and object styles) to the full style the sorted cell carries.
        const style = cell?.s ? (styles.getStyleByCell(cell) ?? undefined) : undefined
        const priorRow = order ? (priorRowOf.get(row) ?? row) : row
        const priorCell = cellDatas[priorRow - range.startRow]?.[columnOffset]
        // Without an order every cell counts as moved (move-range targets).
        const styleMoved = order === undefined || !sameStyleRef(cell?.s, priorCell?.s)
        const hasContent =
          cell !== null &&
          cell !== undefined &&
          ('v' in cell ||
            (typeof cell.f === 'string' && cell.f.length > 0) ||
            (typeof cell.si === 'string' && cell.si.length > 0) ||
            cell.p !== undefined ||
            style !== undefined)
        if (!hasContent) {
          rowValues[column] = null
          continue
        }
        // A moved cell replaces the target's formatting wholesale: reset
        // first so the fill that used to live there does not linger.
        if (styleMoved) (resets[row] ??= {})[column] = { s: null }
        const styleOut = styleMoved
          ? style
          : typeof cell.s === 'object' && cell.s !== null
            ? cell.s
            : undefined
        rowValues[column] = {
          ...('v' in cell ? { v: cell.v } : {}),
          ...(cell.t != null ? { t: cell.t } : {}),
          ...(typeof cell.f === 'string' && cell.f.length > 0 ? { f: cell.f } : {}),
          // shared-formula followers carry si without f; the journal's
          // resolver materializes the real formula from the group master
          ...(typeof cell.si === 'string' && cell.si.length > 0 ? { si: cell.si } : {}),
          ...(cell.p !== undefined ? { p: cell.p } : {}),
          ...(styleOut !== undefined ? { s: styleOut } : {}),
        }
      }
      cellValue[row] = rowValues
    }
    recordSetRangeValues(state.editJournal, sheetId, resets)
    recordSetRangeValues(state.editJournal, sheetId, cellValue, resolveSharedFormula)
  }
}

function sameStyleRef(left: unknown, right: unknown): boolean {
  if (left === right) return true
  if (typeof left === 'object' && left !== null && typeof right === 'object' && right !== null) {
    return JSON.stringify(left) === JSON.stringify(right)
  }
  return !left && !right
}
